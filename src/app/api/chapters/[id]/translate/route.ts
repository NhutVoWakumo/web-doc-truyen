import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: chapter, error } = await user.database
      .from("chapters")
      .select("id,source_text,translated_text,translation_status,book_id,books!inner(owner_id)")
      .eq("id", id)
      .eq("books.owner_id", user.id)
      .single();

    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });
    if (chapter.translated_text || chapter.translation_status === "ready") return NextResponse.json({ state: "ready", message: "Chương này đã dịch xong." });
    if (chapter.translation_status === "translating") {
      return NextResponse.json({ state: "translating", message: "Chương này đang được dịch." });
    }

    const database = serviceDatabase();
    const { data: existing, error: existingError } = await database
      .from("translation_jobs")
      .select("id,status")
      .eq("chapter_id", chapter.id)
      .in("status", ["queued", "running"])
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing) return NextResponse.json({ state: existing.status === "running" ? "translating" : "queued", message: "Chương đã nằm trong hàng đợi dịch." });

    const { data: failedJob, error: failedJobError } = await database
      .from("translation_jobs")
      .select("id")
      .eq("chapter_id", chapter.id)
      .eq("status", "failed")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (failedJobError) throw failedJobError;

    const jobPayload = { status: "queued", attempts: 0, next_run_at: new Date().toISOString(), locked_at: null, finished_at: null, error_message: null };
    const { error: queueError } = failedJob
      ? await database.from("translation_jobs").update(jobPayload).eq("id", failedJob.id)
      : await database.from("translation_jobs").insert({ chapter_id: chapter.id, ...jobPayload });
    if (queueError) throw queueError;

    const { error: statusError } = await database.from("chapters").update({ translation_status: "queued" }).eq("id", chapter.id);
    if (statusError) throw statusError;
    return NextResponse.json({ state: "queued", message: "Đã xếp chương vào hàng đợi dịch an toàn." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 });
  }
}
