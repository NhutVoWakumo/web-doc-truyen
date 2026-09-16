import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

// Must match the Worker heartbeat/recovery window. A shorter reader-side
// cutoff can unlock a healthy slow stream and cause duplicate claims.
const TRANSLATION_STALE_AFTER_MS = 2 * 60_000;

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const payload = await request.json().catch(() => ({})) as { windowChapterIds?: unknown; manualRetry?: unknown };
    const { data: chapter, error } = await user.database
      .from("chapters")
      .select("id,chapter_number,source_text,translated_text,translation_status,book_id,books!inner(owner_id)")
      .eq("id", id)
      .eq("books.owner_id", user.id)
      .single();

    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });
    const isWindowRequest = Array.isArray(payload.windowChapterIds);
    const isManualRetry = payload.manualRetry === true;
    if (!isWindowRequest && (chapter.translated_text || chapter.translation_status === "ready")) return NextResponse.json({ state: "ready", chapterIds: [], message: "Chương này đã dịch xong." });
    if (!isWindowRequest && chapter.translation_status === "translating" && !isManualRetry) return NextResponse.json({ state: "translating", chapterIds: [chapter.id], message: "Chương này đang được dịch." });

    const database = serviceDatabase();
    const { data: translationSettings, error: settingsError } = await user.database
      .from("app_settings")
      .select("translation_mode,prefetch_chapters")
      .eq("owner_id", user.id)
      .maybeSingle();
    // Keep the existing N+2 behaviour during the tiny window before the
    // settings migration is applied; no translation job should fail merely
    // because a new optional preference column is not present yet.
    if (settingsError && !/translation_mode|prefetch_chapters|PGRST205/i.test(settingsError.message)) throw settingsError;
    const translationMode = translationSettings?.translation_mode === "continuous" ? "continuous" : "window";
    const prefetchChapters = Math.min(5, Math.max(1, translationSettings?.prefetch_chapters ?? 2));
    const suppliedIds = Array.isArray(payload.windowChapterIds)
      ? [...new Set(payload.windowChapterIds.filter((value): value is string => typeof value === "string"))].slice(0, 6)
      : [chapter.id];
    const requestedIds = translationMode === "window"
      ? suppliedIds.slice(0, prefetchChapters + 1)
      : [chapter.id];
    if (!requestedIds.includes(chapter.id)) requestedIds.unshift(chapter.id);
    if (translationMode === "continuous" && chapter.chapter_number != null) {
      // Continuous mode only seeds the nearest untranslated chapter. The
      // Worker appends one successor after each completed chapter, avoiding a
      // book-wide job burst while still progressing without reader clicks.
      const { data: nextUndone, error: nextUndoneError } = await user.database
        .from("chapters")
        .select("id")
        .eq("book_id", chapter.book_id)
        .gte("chapter_number", chapter.chapter_number)
        .is("translated_text", null)
        .neq("translation_status", "failed")
        .order("chapter_number")
        .limit(1)
        .maybeSingle();
      if (nextUndoneError) throw nextUndoneError;
      if (nextUndone?.id && !requestedIds.includes(nextUndone.id)) requestedIds.push(nextUndone.id);
    }
    const priorityByChapter = new Map(requestedIds.map((chapterId, index) => [chapterId, requestedIds.length - index]));
    const { data: windowChapters, error: windowError } = await user.database
      .from("chapters")
      .select("id,source_text,translated_text,translation_status")
      .eq("book_id", chapter.book_id)
      .in("id", requestedIds);
    if (windowError || !windowChapters || windowChapters.length !== requestedIds.length) return NextResponse.json({ error: "Cửa sổ dịch không hợp lệ." }, { status: 400 });

    const { data: activeJobs, error: activeJobsError } = await database
      .from("translation_jobs")
      .select("id,chapter_id,status,locked_at,error_message,chapters!inner(book_id)")
      .eq("chapters.book_id", chapter.book_id)
      .in("status", ["queued", "running"]);
    if (activeJobsError) throw activeJobsError;
    // Terminal jobs are normally reflected on chapters by the Worker. Fetch
    // the current window too, because a Worker interruption can leave a
    // checkpoint labelled "translating" after its job already failed.
    const { data: terminalJobs, error: terminalJobsError } = await database
      .from("translation_jobs")
      .select("id,chapter_id,status,locked_at,error_message,created_at")
      .in("chapter_id", requestedIds)
      .in("status", ["failed", "cancelled"])
      .order("created_at", { ascending: false });
    if (terminalJobsError) throw terminalJobsError;
    // An explicit reader action can rescue a checkpoint after the Worker has
    // stopped. It never restarts a fresh running stream: only queued jobs, or
    // a lock older than the Worker stale cutoff, are returned to the queue.
    const staleBefore = Date.now() - TRANSLATION_STALE_AFTER_MS;
    const latestTerminalByChapter = new Map<string, typeof terminalJobs extends Array<infer Job> ? Job : never>();
    for (const job of terminalJobs ?? []) if (!latestTerminalByChapter.has(job.chapter_id)) latestTerminalByChapter.set(job.chapter_id, job);
    const recoverableJobs = isManualRetry
      ? [
          ...(activeJobs ?? []).filter((job) => requestedIds.includes(job.chapter_id) && (job.status === "queued" || (job.status === "running" && job.locked_at && new Date(job.locked_at).getTime() < staleBefore))),
          ...[...latestTerminalByChapter.values()],
        ]
      : [];
    if (recoverableJobs.length) {
      const recoveredIds = recoverableJobs.map((job) => job.id);
      const recoveredChapterIds = recoverableJobs.map((job) => job.chapter_id);
      const { error: recoverError } = await database.from("translation_jobs").update({ status: "queued", attempts: 0, next_run_at: new Date().toISOString(), locked_at: null, finished_at: null, error_message: null }).in("id", recoveredIds);
      if (recoverError) throw recoverError;
      const { error: chapterRecoverError } = await database.from("chapters").update({ translation_status: "queued", translation_error: null, translation_chunk_draft: null }).in("id", recoveredChapterIds).is("translated_text", null);
      if (chapterRecoverError) throw chapterRecoverError;
      const terminalFailedChapterIds = recoverableJobs.filter((job) => job.status === "failed").map((job) => job.chapter_id);
      if (terminalFailedChapterIds.length) {
        // A residual-Hanzi repair draft has already consumed its bounded
        // repair attempts. A new explicit retry must start this *one slice*
        // from source instead of repeatedly repairing the same poisoned draft.
        // Completed durable chunks and the chapter cursor remain untouched.
        const { error: resetRepairError } = await database.from("chapters")
          .update({ translation_raw_draft: null, translation_repair_attempts: 0 })
          .in("id", terminalFailedChapterIds)
          .is("translated_text", null);
        if (resetRepairError) throw resetRepairError;
      }
    }
    const queuedOutsideWindow = translationMode === "window" ? (activeJobs ?? []).filter((job) => job.status === "queued" && !requestedIds.includes(job.chapter_id)) : [];
    if (queuedOutsideWindow.length) {
      const cancelledIds = queuedOutsideWindow.map((job) => job.id);
      const obsoleteChapterIds = queuedOutsideWindow.map((job) => job.chapter_id);
      const { error: cancelError } = await database.from("translation_jobs").update({ status: "cancelled", finished_at: new Date().toISOString(), locked_at: null, error_message: "Rời khỏi cửa sổ đọc N..N+2." }).in("id", cancelledIds);
      if (cancelError) throw cancelError;
      const { error: idleError } = await database.from("chapters").update({ translation_status: "idle" }).in("id", obsoleteChapterIds).is("translated_text", null);
      if (idleError) throw idleError;
    }

    const recoveredJobIds = new Set(recoverableJobs.map((job) => job.id));
    const recoveredChapterIds = new Set(recoverableJobs.map((job) => job.chapter_id));
    const activeByChapter = new Map((activeJobs ?? []).filter((job) => requestedIds.includes(job.chapter_id)).map((job) => [job.chapter_id, recoveredJobIds.has(job.id) ? "queued" : job.status]));
    for (const job of recoverableJobs) activeByChapter.set(job.chapter_id, "queued");
    const chapterById = new Map(windowChapters.map((item) => [item.id, item]));
    const orderedWindow = requestedIds.flatMap((chapterId) => {
      const item = chapterById.get(chapterId);
      return item ? [item] : [];
    });
    // A failed provider request must be visible and stable. Never silently
    // requeue it from reader prefetch; only the explicit retry button carries
    // manualRetry and is allowed to spend another AI request.
    const eligible = orderedWindow.filter((item) => item.source_text && !item.translated_text && (item.translation_status !== "translating" || recoveredChapterIds.has(item.id)) && (item.translation_status !== "failed" || isManualRetry));
    const toQueue = eligible.filter((item) => !activeByChapter.has(item.id));
    const failedIds = isManualRetry ? toQueue.filter((item) => item.translation_status === "failed").map((item) => item.id) : [];
    if (failedIds.length) {
      const { error: retryError } = await database.from("translation_jobs").update({ status: "queued", attempts: 0, next_run_at: new Date().toISOString(), locked_at: null, finished_at: null, error_message: null }).in("chapter_id", failedIds).in("status", ["failed", "cancelled"]);
      if (retryError) throw retryError;
    }
    const chunkRetryChapterIds = [...new Set([...recoveredChapterIds, ...failedIds])];
    if (chunkRetryChapterIds.length) {
      // Manual retry reopens only the unfinished durable slice. Completed
      // slices remain immutable and are never sent to the provider again.
      const { error: chunkRetryError } = await database
        .from("translation_chunks")
        .update({ status: "queued", attempts: 0, claim_token: null, locked_at: null, finished_at: null, error_message: null })
        .in("chapter_id", chunkRetryChapterIds)
        .eq("status", "failed");
      // Vercel and the independently deployed DB migration may overlap for a
      // minute. Preserve the legacy retry path only for that known schema
      // cache miss; every other database error must still surface.
      if (chunkRetryError && !/PGRST205|translation_chunks/i.test(chunkRetryError.message)) throw chunkRetryError;
    }
    const { data: retriedJobs, error: retriedError } = failedIds.length
      ? await database.from("translation_jobs").select("chapter_id").in("chapter_id", failedIds).eq("status", "queued")
      : { data: [], error: null };
    if (retriedError) throw retriedError;
    const retriedChapterIds = new Set((retriedJobs ?? []).map((job) => job.chapter_id));
    const inserts = toQueue.filter((item) => !retriedChapterIds.has(item.id)).map((item) => ({ chapter_id: item.id, status: "queued", attempts: 0, next_run_at: new Date().toISOString(), priority: priorityByChapter.get(item.id) ?? 0 }));
    if (inserts.length) {
      const { error: insertError } = await database.from("translation_jobs").insert(inserts);
      if (insertError) throw insertError;
    }
    const queuedChapterIds = [...new Set([...activeByChapter.keys(), ...eligible.map((item) => item.id)])];
    const runningChapterIds = [...activeByChapter.entries()].filter(([, status]) => status === "running").map(([chapterId]) => chapterId);
    const queuedOnlyIds = queuedChapterIds.filter((chapterId) => !runningChapterIds.includes(chapterId));
    // Never turn a claimed Worker job back into queued. That hid genuine live
    // translation state whenever the reader refreshed its N..N+2 window.
    if (queuedOnlyIds.length) {
      const { error: statusError } = await database.from("chapters").update({ translation_status: "queued" }).in("id", queuedOnlyIds).is("translated_text", null);
      if (statusError) throw statusError;
    }
    if (runningChapterIds.length) {
      const { error: statusError } = await database.from("chapters").update({ translation_status: "translating" }).in("id", runningChapterIds).is("translated_text", null);
      if (statusError) throw statusError;
    }
    // The reader is bounded by its selected N-window. Continuous mode seeds
    // one chapter only; the Worker appends successors after completion.
    await Promise.all([...priorityByChapter.entries()].map(async ([chapterId, priority]) => {
      await database.from("translation_jobs").update({ priority }).eq("chapter_id", chapterId).eq("status", "queued");
    }));
    await triggerWorker();
    const chapterWasRecovered = recoveredChapterIds.has(chapter.id);
    const state = chapter.translated_text || chapter.translation_status === "ready" ? "ready" : activeByChapter.get(chapter.id) === "running" ? "translating" : "queued";
    return NextResponse.json({ state, chapterIds: queuedChapterIds, message: chapterWasRecovered ? "Đã khôi phục checkpoint và đánh thức hàng dịch." : translationMode === "continuous" ? "Đã giữ luồng dịch liên tục." : `Đã giữ cửa sổ dịch trước ${prefetchChapters} chương.` });

  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 });
  }
}

async function triggerWorker() {
  const signupUrl = process.env.WORKER_SIGNUP_URL;
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  if (!signupUrl || !secret) return;
  const endpoint = new URL(signupUrl);
  endpoint.pathname = "/run";
  endpoint.search = "";
  try {
    await fetch(endpoint, {
      method: "POST",
      headers: { "x-crawl-bridge-secret": secret },
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
  } catch {
    // Cron remains a safe fallback if the immediate wake-up is temporarily
    // unavailable. The queued job and its daily budget guard are unchanged.
  }
}
