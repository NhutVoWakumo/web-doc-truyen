import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const payload = await request.json().catch(() => ({})) as { windowChapterIds?: unknown };
    const { data: chapter, error } = await user.database
      .from("chapters")
      .select("id,source_text,translated_text,translation_status,book_id,books!inner(owner_id)")
      .eq("id", id)
      .eq("books.owner_id", user.id)
      .single();

    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });
    const isWindowRequest = Array.isArray(payload.windowChapterIds);
    if (!isWindowRequest && (chapter.translated_text || chapter.translation_status === "ready")) return NextResponse.json({ state: "ready", chapterIds: [], message: "Chương này đã dịch xong." });
    if (!isWindowRequest && chapter.translation_status === "translating") return NextResponse.json({ state: "translating", chapterIds: [chapter.id], message: "Chương này đang được dịch." });

    const database = serviceDatabase();
    const requestedIds = Array.isArray(payload.windowChapterIds)
      ? [...new Set(payload.windowChapterIds.filter((value): value is string => typeof value === "string"))].slice(0, 3)
      : [chapter.id];
    if (!requestedIds.includes(chapter.id)) requestedIds.unshift(chapter.id);
    const { data: windowChapters, error: windowError } = await user.database
      .from("chapters")
      .select("id,source_text,translated_text,translation_status")
      .eq("book_id", chapter.book_id)
      .in("id", requestedIds);
    if (windowError || !windowChapters || windowChapters.length !== requestedIds.length) return NextResponse.json({ error: "Cửa sổ dịch không hợp lệ." }, { status: 400 });

    const { data: activeJobs, error: activeJobsError } = await database
      .from("translation_jobs")
      .select("id,chapter_id,status,chapters!inner(book_id)")
      .eq("chapters.book_id", chapter.book_id)
      .in("status", ["queued", "running"]);
    if (activeJobsError) throw activeJobsError;
    const queuedOutsideWindow = (activeJobs ?? []).filter((job) => job.status === "queued" && !requestedIds.includes(job.chapter_id));
    if (queuedOutsideWindow.length) {
      const cancelledIds = queuedOutsideWindow.map((job) => job.id);
      const obsoleteChapterIds = queuedOutsideWindow.map((job) => job.chapter_id);
      const { error: cancelError } = await database.from("translation_jobs").update({ status: "cancelled", finished_at: new Date().toISOString(), locked_at: null, error_message: "Rời khỏi cửa sổ đọc N..N+2." }).in("id", cancelledIds);
      if (cancelError) throw cancelError;
      const { error: idleError } = await database.from("chapters").update({ translation_status: "idle" }).in("id", obsoleteChapterIds).is("translated_text", null);
      if (idleError) throw idleError;
    }

    const activeByChapter = new Map((activeJobs ?? []).filter((job) => requestedIds.includes(job.chapter_id)).map((job) => [job.chapter_id, job.status]));
    const chapterById = new Map(windowChapters.map((item) => [item.id, item]));
    const orderedWindow = requestedIds.flatMap((chapterId) => {
      const item = chapterById.get(chapterId);
      return item ? [item] : [];
    });
    const eligible = orderedWindow.filter((item) => item.source_text && !item.translated_text && item.translation_status !== "translating");
    const toQueue = eligible.filter((item) => !activeByChapter.has(item.id));
    const failedIds = toQueue.map((item) => item.id);
    if (failedIds.length) {
      const { error: retryError } = await database.from("translation_jobs").update({ status: "queued", attempts: 0, next_run_at: new Date().toISOString(), locked_at: null, finished_at: null, error_message: null }).in("chapter_id", failedIds).in("status", ["failed", "cancelled"]);
      if (retryError) throw retryError;
    }
    const { data: retriedJobs, error: retriedError } = failedIds.length
      ? await database.from("translation_jobs").select("chapter_id").in("chapter_id", failedIds).eq("status", "queued")
      : { data: [], error: null };
    if (retriedError) throw retriedError;
    const retriedChapterIds = new Set((retriedJobs ?? []).map((job) => job.chapter_id));
    const inserts = toQueue.filter((item) => !retriedChapterIds.has(item.id)).map((item) => ({ chapter_id: item.id, status: "queued", attempts: 0, next_run_at: new Date().toISOString() }));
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
    return NextResponse.json({ state: activeByChapter.get(chapter.id) === "running" ? "translating" : "queued", chapterIds: queuedChapterIds, message: "Đã giữ cửa sổ dịch N đến N+2." });

  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 });
  }
}
