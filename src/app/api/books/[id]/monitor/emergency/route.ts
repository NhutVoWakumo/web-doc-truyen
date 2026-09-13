import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

const EMERGENCY_COOLDOWN_MS = 45_000;
const STALE_AFTER_MS = 2 * 60_000;
const restarts = new Map<string, number>();

type TranslationJobRow = {
  id: string;
  chapter_id: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  attempts: number;
  next_run_at: string;
  locked_at: string | null;
  created_at: string;
};

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: book, error: bookError } = await user.database
      .from("books")
      .select("id,last_read_number")
      .eq("id", id)
      .maybeSingle();
    if (bookError) throw bookError;
    if (!book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });

    const cooldownKey = `${user.id}:${id}`;
    const remainingMs = EMERGENCY_COOLDOWN_MS - (Date.now() - (restarts.get(cooldownKey) ?? 0));
    if (remainingMs > 0) {
      return NextResponse.json({ error: `Vừa khởi động lại. Hãy chờ ${Math.ceil(remainingMs / 1_000)} giây để tránh lệnh trùng.` }, { status: 429 });
    }

    const database = serviceDatabase();
    const { data: settings, error: settingsError } = await user.database
      .from("app_settings")
      .select("translation_mode,prefetch_chapters")
      .eq("owner_id", user.id)
      .maybeSingle();
    if (settingsError) throw settingsError;
    const translationMode = settings?.translation_mode === "continuous" ? "continuous" : "window";
    const windowSize = translationMode === "continuous" ? 1 : Math.min(5, Math.max(1, settings?.prefetch_chapters ?? 2)) + 1;

    let chapterQuery = user.database
      .from("chapters")
      .select("id,chapter_number,translation_status,translated_text")
      .eq("book_id", id)
      .order("chapter_number")
      .limit(windowSize);
    if (book.last_read_number != null) chapterQuery = chapterQuery.gte("chapter_number", book.last_read_number);
    if (translationMode === "continuous") chapterQuery = chapterQuery.is("translated_text", null);
    const { data: windowChapters, error: chapterError } = await chapterQuery;
    if (chapterError) throw chapterError;
    // Window mode must never skip translated neighbours and reach farther
    // than N + the configured prefetch distance.
    const chapters = (windowChapters ?? []).filter((chapter) => !chapter.translated_text);
    if (!chapters?.length) return NextResponse.json({ message: "Không có chương chưa dịch trong cửa sổ đọc." });

    const chapterIds = chapters.map((chapter) => chapter.id);
    const { data: jobRows, error: jobsError } = await database
      .from("translation_jobs")
      .select("id,chapter_id,status,attempts,next_run_at,locked_at,created_at")
      .in("chapter_id", chapterIds)
      .order("created_at", { ascending: false });
    if (jobsError) throw jobsError;

    const now = Date.now();
    const staleBefore = new Date(now - STALE_AFTER_MS);
    const jobs = (jobRows ?? []) as TranslationJobRow[];
    const latestByChapter = new Map<string, TranslationJobRow>();
    for (const job of jobs) if (!latestByChapter.has(job.chapter_id)) latestByChapter.set(job.chapter_id, job);
    const healthyRunningJobs = [...latestByChapter.values()].filter((job) => job.status === "running" && job.locked_at && new Date(job.locked_at) >= staleBefore);
    const recoverableJobs = [...latestByChapter.values()].filter((job) =>
      job.status === "queued"
      || job.status === "failed"
      || job.status === "cancelled"
      || (job.status === "running" && (!job.locked_at || new Date(job.locked_at) < staleBefore))
    );
    const chaptersWithoutJob = chapters.filter((chapter) => !latestByChapter.has(chapter.id));
    const recoverableChapterIds = new Set(recoverableJobs.map((job) => job.chapter_id));

    // A second serverless instance does not share the in-memory cooldown. The
    // freshly queued timestamp is therefore also used as a short durable
    // idempotency signal after the first emergency reset.
    const recentThreshold = now - EMERGENCY_COOLDOWN_MS;
    const alreadyRecovering = recoverableJobs.length > 0
      && chaptersWithoutJob.length === 0
      && recoverableJobs.every((job) => job.status === "queued"
        && job.attempts === 0
        && new Date(job.next_run_at).getTime() >= recentThreshold
        && new Date(job.next_run_at).getTime() <= now + 5_000);
    if (alreadyRecovering) {
      return NextResponse.json({ error: "Luồng vừa được khởi động lại. Hãy chờ tối đa 45 giây để Worker nhận checkpoint." }, { status: 429 });
    }

    for (const chapter of chaptersWithoutJob) recoverableChapterIds.add(chapter.id);

    // Invalidate only unfinished/stale slices. Completed chunks and the
    // chapter's durable translation_draft/translation_cursor are preserved.
    if (recoverableChapterIds.size) {
      const resetChunk = { status: "queued", attempts: 0, claim_token: null, draft_text: null, locked_at: null, finished_at: null, error_message: null };
      const { error: failedChunkError } = await database
        .from("translation_chunks")
        .update(resetChunk)
        .in("chapter_id", [...recoverableChapterIds])
        .eq("status", "failed");
      if (failedChunkError) throw failedChunkError;
      const { error: staleChunkError } = await database
        .from("translation_chunks")
        .update(resetChunk)
        .in("chapter_id", [...recoverableChapterIds])
        .eq("status", "running")
        .or(`locked_at.is.null,locked_at.lt.${staleBefore.toISOString()}`);
      if (staleChunkError) throw staleChunkError;
    }

    if (recoverableJobs.length) {
      const { error: resetError } = await database
        .from("translation_jobs")
        .update({ status: "queued", attempts: 0, next_run_at: new Date().toISOString(), locked_at: null, finished_at: null, error_message: null })
        .in("id", recoverableJobs.map((job) => job.id));
      if (resetError) throw resetError;
    }

    if (chaptersWithoutJob.length) {
      for (const [index, chapter] of chaptersWithoutJob.entries()) {
        const { error: insertError } = await database.from("translation_jobs").insert({
          chapter_id: chapter.id,
          status: "queued",
          attempts: 0,
          next_run_at: new Date().toISOString(),
          priority: chaptersWithoutJob.length - index,
        });
        // A concurrent reader request may have created the same active job.
        // The partial unique index makes that harmless and prevents a second
        // provider stream.
        if (insertError && insertError.code !== "23505") throw insertError;
      }
    }

    if (recoverableChapterIds.size) {
      const { error: statusError } = await database
        .from("chapters")
        .update({ translation_status: "queued", translation_error: null, translation_chunk_draft: null })
        .in("id", [...recoverableChapterIds]);
      if (statusError) throw statusError;
    }
    if (!healthyRunningJobs.length && recoverableChapterIds.size) {
      const { error: leaseError } = await database
        .from("translation_worker_leases")
        .update({ locked_until: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("owner_id", user.id);
      if (leaseError) throw leaseError;
    }

    const wakeResult = recoverableChapterIds.size ? await wakeWorker() : true;
    restarts.set(cooldownKey, Date.now());
    const protectedRunning = healthyRunningJobs.length;
    if (!wakeResult) {
      return NextResponse.json({
        recovered: recoverableChapterIds.size,
        protectedRunning,
        error: `Đã đưa ${recoverableChapterIds.size} chương về hàng chờ an toàn nhưng Worker chưa phản hồi. Cron sẽ tự nhận lại; bạn có thể bấm “Đánh thức Worker” sau một lát.`,
      }, { status: 503, headers: { "cache-control": "no-store" } });
    }
    return NextResponse.json({
      recovered: recoverableChapterIds.size,
      protectedRunning,
      message: recoverableChapterIds.size
        ? `Đã khôi phục ${recoverableChapterIds.size} chương từ checkpoint đã lưu và đánh thức Worker đúng một lần.${protectedRunning ? ` ${protectedRunning} chương còn heartbeat được giữ nguyên.` : ""}`
        : protectedRunning
          ? `Không reset vì ${protectedRunning} chương vẫn còn heartbeat khỏe.`
          : "Không có checkpoint lỗi hoặc job trong cửa sổ đọc cần khởi động lại.",
    }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể khởi động lại luồng dịch." }, { status: 400 });
  }
}

async function wakeWorker() {
  const workerUrl = process.env.WORKER_SIGNUP_URL;
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  if (!workerUrl || !secret) return false;
  const endpoint = new URL(workerUrl);
  endpoint.pathname = "/run";
  endpoint.search = "";
  try {
    const response = await fetch(endpoint, { method: "POST", headers: { "x-crawl-bridge-secret": secret }, cache: "no-store", signal: AbortSignal.timeout(4_000) });
    return response.ok;
  } catch {
    return false;
  }
}
