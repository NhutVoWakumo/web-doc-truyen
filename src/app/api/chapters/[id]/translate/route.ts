import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: chapter, error } = await user.database
      .from("chapters")
      .select("id, title, source_text, translated_text, book_id, books!inner(owner_id)")
      .eq("id", id)
      .eq("books.owner_id", user.id)
      .single();
    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });

    if (chapter.translated_text) return NextResponse.json({ queued: false, message: "Chương này đã dịch xong." });
    const { data: settings, error: settingsError } = await user.database.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (settingsError) throw settingsError;
    if (!settings?.ai_model) return NextResponse.json({ error: "Hãy chọn model trong Settings trước." }, { status: 400 });
    const { error: jobError } = await user.database.from("translation_jobs").insert({ chapter_id: chapter.id });
    if (jobError?.code === "23505") return NextResponse.json({ queued: false, message: "Chương đang được xếp hàng dịch." });
    if (jobError) throw jobError;
    return NextResponse.json({ queued: true, message: "Đã xếp hàng dịch. Worker sẽ xử lý trong tối đa 5 phút." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 });
  }
}
