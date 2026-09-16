import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

const BATCH_LIMIT = 12;
const STALE_AFTER_MS = 2 * 60_000;
const COOLDOWN_MS = 45_000;
const retries = new Map<string, number>();

type Job = {
  id: string;
  chapter_id: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  locked_at: string | null;
  created_at: string;
};

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id: bookId } = await context.params;
    const cooldownKey = `${user.id}:${bookId}`;
    const remaining = COOLDOWN_MS - (Date.now() - (retries.get(cooldownKey) ?? 0));
    if (remaining > 0) return NextResponse.json({ error: `Vừa xếp lại hàng lỗi. Hãy chờ ${Math.ceil(remaining / 1_000)} giây.` }, { status: 429 });

    const { data: book, error: bookError } = await user.database
      .from("books")
      .select("id,last_read_number")
      .eq("id", bookId)
      .maybeSingle();
    if (bookError) throw bookError;
    if (!book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    if (book.last_read_number == null) return NextResponse.json({ error: "Hãy mở ít nhất một chương trước khi dùng retry hàng loạt." }, { status: 400 });

    // This deliberately excludes `idle`: the button repairs only known failed
    // or abandoned work, never turns every unread chapter into paid AI jobs.
    const { data: candidates, error: chapterError } = await user.database
      .from("chapters")
      .select("id,chapter_number,translation_status,translated_text")
      .eq("book_id", bookId)
      .gte("chapter_number", book.last_read_number)
      .in("translation_status", ["failed", "queued", "translating"])
      .is("translated_text", null)
      .order("chapter_number")
      .limit(80);
    if (chapterError) throw chapterError;

    const database = serviceDatabase();
    const candidateIds = (candidates ?? []).map((chapter) => chapter.id);
    if (!candidateIds.length) return NextResponse.json({ message: "Không có chương lỗi hoặc bị treo sau chương đang đọc." });
    const { data: jobRows, error: jobsError } = await database
      .from("translation_jobs")
      .select("id,chapter_id,status,locked_at,created_at")
      .in("chapter_id", candidateIds)
      .order("created_at", { ascending: false });
    if (jobsError) throw jobsError;

    const latestByChapter = new Map<string, Job>();
    for (const job of (jobRows ?? []) as Job[]) if (!latestByChapter.has(job.chapter_id)) latestByChapter.set(job.chapter_id, job);
    const staleBefore = Date.now() - STALE_AFTER_MS;
    const recoverable = (candidates ?? []).filter((chapter) => {
      const job = latestByChapter.get(chapter.id);
      if (chapter.translation_status === "failed") return true;
      if (!job) return chapter.translation_status === "translating";
      return job.status === "failed" || job.status === "cancelled"
        || (job.status === "queued" && new Date(job.created_at).getTime() < staleBefore)
        || (job.status === "running" && (!job.locked_at || new Date(job.locked_at).getTime() < staleBefore));
    }).slice(0, BATCH_LIMIT);
    if (!recoverable.length) return NextResponse.json({ message: "Các chương trong hàng hiện vẫn có Worker xử lý; chưa cần tạo retry mới." });

    const chapterIds = recoverable.map((chapter) => chapter.id);
    const reusableJobIds = chapterIds.flatMap((chapterId) => {
      const job = latestByChapter.get(chapterId);
      return job && ["queued", "running", "failed", "cancelled"].includes(job.status) ? [job.id] : [];
    });
    const now = new Date().toISOString();
    if (reusableJobIds.length) {
      const { error } = await database.from("translation_jobs")
        .update({ status: "queued", attempts: 0, next_run_at: now, locked_at: null, finished_at: null, error_message: null })
        .in("id", reusableJobIds);
      if (error) throw error;
    }
    // A terminal `done` record is not reusable; create a fresh active job in
    // that corrupted/legacy state rather than marking the chapter queued with
    // no worker-visible job.
    const withoutReusableJob = recoverable.filter((chapter) => !reusableJobIds.includes(latestByChapter.get(chapter.id)?.id ?? ""));
    if (withoutReusableJob.length) {
      const { error } = await database.from("translation_jobs").insert(withoutReusableJob.map((chapter, index) => ({
        chapter_id: chapter.id, status: "queued", attempts: 0, next_run_at: now, priority: BATCH_LIMIT - index,
      })));
      if (error && error.code !== "23505") throw error;
    }
    const { error: chunkError } = await database.from("translation_chunks")
      .update({ status: "queued", attempts: 0, claim_token: null, locked_at: null, finished_at: null, error_message: null })
      .in("chapter_id", chapterIds)
      .eq("status", "failed");
    if (chunkError && !/PGRST205|translation_chunks/i.test(chunkError.message)) throw chunkError;
    const { error: statusError } = await database.from("chapters")
      .update({ translation_status: "queued", translation_error: null, translation_chunk_draft: null })
      .in("id", chapterIds)
      .is("translated_text", null);
    if (statusError) throw statusError;
    const previouslyFailedIds = recoverable.filter((chapter) => chapter.translation_status === "failed").map((chapter) => chapter.id);
    if (previouslyFailedIds.length) {
      // Failed Hanzi repairs must get a fresh translation of the unfinished
      // source slice. Keep the cursor and completed chunks, but never feed a
      // known-invalid raw draft back into another paid repair attempt.
      const { error: resetRepairError } = await database.from("chapters")
        .update({ translation_raw_draft: null, translation_repair_attempts: 0 })
        .in("id", previouslyFailedIds)
        .is("translated_text", null);
      if (resetRepairError) throw resetRepairError;
    }

    retries.set(cooldownKey, Date.now());
    const woke = await wakeWorker();
    return NextResponse.json({
      recovered: chapterIds.length,
      chapterNumbers: recoverable.map((chapter) => chapter.chapter_number),
      message: woke
        ? `Đã xếp lại ${chapterIds.length} chương lỗi/treo từ checkpoint và đánh thức Worker một lần.`
        : `Đã xếp lại ${chapterIds.length} chương từ checkpoint. Worker chưa phản hồi ngay; cron sẽ nhận hàng chờ.`,
    }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể retry hàng loạt." }, { status: 400 });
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
    return (await fetch(endpoint, { method: "POST", headers: { "x-crawl-bridge-secret": secret }, cache: "no-store", signal: AbortSignal.timeout(4_000) })).ok;
  } catch { return false; }
}
