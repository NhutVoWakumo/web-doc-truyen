import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";
export const maxDuration = 60;

const prompt = "Bạn là dịch giả tiểu thuyết huyền huyễn Trung Quốc sang tiếng Việt. Giữ nguyên diễn biến, tên riêng, cảnh giới; dịch tự nhiên, không lược bỏ. Trả JSON hợp lệ duy nhất: {\"title\":\"tiêu đề Việt\",\"content\":\"bản dịch\"}.";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { force = false } = await request.json().catch(() => ({})) as { force?: boolean };
    const { data: chapter, error } = await user.database.from("chapters").select("id,title,source_text,translated_text,book_id,books!inner(owner_id)").eq("id", id).eq("books.owner_id", user.id).single();
    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });
    if (chapter.translated_text && !force) return NextResponse.json({ translated: false, message: "Chương này đã dịch xong." });
    const { data: settings } = await user.database.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (!settings?.ai_model) return NextResponse.json({ error: "Hãy chọn model trong Settings trước." }, { status: 400 });
    const baseUrl = process.env.OPENAI_BASE_URL ?? process.env.AI_BASE_URL;
    const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY;
    if (!baseUrl || !apiKey) return NextResponse.json({ error: "AI chưa được cấu hình trên server." }, { status: 503 });
    const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` }, body: JSON.stringify({ model: settings.ai_model, temperature: 0.3, messages: [{ role: "system", content: prompt }, { role: "user", content: `Tiêu đề chương: ${chapter.title}\n\nNội dung gốc:\n${chapter.source_text}` }] }) });
    if (!response.ok) return NextResponse.json({ error: `AI provider HTTP ${response.status}.` }, { status: 502 });
    const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const raw = data.choices?.[0]?.message?.content?.trim();
    if (!raw) return NextResponse.json({ error: "AI không trả bản dịch." }, { status: 502 });
    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, "")) as { title?: string; content?: string };
    if (!parsed.content) return NextResponse.json({ error: "AI trả sai định dạng bản dịch." }, { status: 502 });
    const { error: saveError } = await user.database.from("chapters").update({ title: parsed.title?.trim() || chapter.title, translated_text: parsed.content.trim(), translation_status: "ready" }).eq("id", chapter.id);
    if (saveError) throw saveError;
    return NextResponse.json({ translated: true, message: force ? "Đã dịch lại chương." : "Đã dịch chương." });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 }); }
}
