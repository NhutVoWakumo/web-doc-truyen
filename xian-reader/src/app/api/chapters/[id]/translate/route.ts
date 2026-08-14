import { requireAllowedUser } from "@/lib/access";
import { serviceDatabase } from "@/lib/database";
import { translateChapter } from "@/lib/translator";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: RouteContext<"/api/chapters/[id]/translate">) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const db = serviceDatabase();
    const { data: chapter, error } = await db
      .from("chapters")
      .select("id, title, source_text, book_id, books!inner(owner_id)")
      .eq("id", id)
      .eq("books.owner_id", user.id)
      .single();
    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });

    const translation = await translateChapter(chapter.title, chapter.source_text);
    const { error: updateError } = await db.from("chapters").update({
      translated_text: translation.text,
      translation_status: "ready",
    }).eq("id", chapter.id);
    if (updateError) throw updateError;
    return NextResponse.json({ translation });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 });
  }
}
