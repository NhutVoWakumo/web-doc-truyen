import { requireAllowedUser } from "@/lib/access";
import { listAvailableModels } from "@/lib/ai-settings";
import { serviceDatabase } from "@/lib/database";
import { translateChapter } from "@/lib/translator";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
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

    const { data: settings, error: settingsError } = await db.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (settingsError) throw settingsError;
    if (!settings?.ai_model) return NextResponse.json({ error: "Hãy chọn model trong Settings trước." }, { status: 400 });
    const availableModels = await listAvailableModels();
    if (!availableModels.includes(settings.ai_model)) return NextResponse.json({ error: "Model đã chọn không còn có tại provider. Hãy chọn lại trong Settings." }, { status: 400 });

    const translation = await translateChapter(chapter.title, chapter.source_text, settings.ai_model);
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
