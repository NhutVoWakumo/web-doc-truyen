type Translation = { title: string; text: string };

const XIANXIA_INSTRUCTIONS = `Bạn là dịch giả tiểu thuyết huyền huyễn, tu tiên Trung Quốc sang tiếng Việt.
Giữ nguyên diễn biến, không lược bỏ, không thêm chi tiết. Dịch tự nhiên như truyện Việt hiện đại.
Giữ nhất quán tên riêng, tông môn, pháp bảo và cảnh giới. Dùng thuật ngữ quen thuộc như Luyện Khí, Trúc Cơ, Kim Đan, Nguyên Anh khi ngữ cảnh phù hợp.
Giữ đoạn thoại, nhịp hành động và dấu câu. Chỉ trả về bản dịch, không bình luận hay giải thích.`;

export async function translateChapter(sourceTitle: string, sourceText: string, model: string): Promise<Translation> {
  const apiKey = process.env.AI_API_KEY ?? process.env.OPENAI_API_KEY;
  const baseUrl = process.env.AI_BASE_URL ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
  if (!apiKey || !model) throw new Error("AI provider hoặc model chưa được cấu hình.");

  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.3,
      max_completion_tokens: 3000,
      messages: [
        { role: "system", content: XIANXIA_INSTRUCTIONS },
        { role: "user", content: `Tiêu đề chương:\n${sourceTitle}\n\nNội dung gốc:\n${sourceText}` },
      ],
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) throw new Error(`AI provider trả về HTTP ${response.status}.`);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }> };
  const content = data.choices?.[0]?.message?.content;
  const text = (typeof content === "string" ? content : content?.map((part) => part.text ?? "").join(""))?.trim();
  if (!text) throw new Error("AI provider không trả về bản dịch.");
  return { title: sourceTitle, text };
}
