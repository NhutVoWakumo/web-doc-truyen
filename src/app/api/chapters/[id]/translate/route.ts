import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 300;

const prompt = `Bạn là dịch giả kiêm biên tập viên chuyên tiểu thuyết huyền huyễn, tu tiên Trung Quốc.

MỤC TIÊU VĂN PHONG
- Viết tiếng Việt tự nhiên, thân thiện với độc giả truyện mạng nhưng vẫn sắc sảo, có nhịp và giàu khí chất tiên hiệp.
- Câu chiến đấu phải gọn, mạnh. Đối thoại phải đúng vai vế, không máy móc, không dài dòng diễn giải thêm.
- Chủ động sắp xếp lại cấu trúc câu Trung Quốc thành câu Việt thuận tai; được tách câu quá dài nhưng tuyệt đối không bỏ ý hoặc thêm tình tiết.

THUẬT NGỮ VÀ TÊN RIÊNG
- Tên người, địa danh, tông môn, công pháp, pháp bảo, cảnh giới và danh xưng dùng âm Hán-Việt nhất quán khi phù hợp.
- Với từ ghép Hán-Việt, giữ đúng thứ tự chữ của nguyên tác. Tuyệt đối không tự đảo danh từ và bổ nghĩa.
- Ví dụ bắt buộc: 神尸 = Thần Thi; 无头神尸 = Vô Đầu Thần Thi; chỉ khi nguyên tác là 尸神 mới dịch là Thi Thần.
- Tiêu đề đầu vào có thể là bản dịch cũ bị sai hoặc đảo chữ; phải tự biên tập lại theo nội dung, không được sao chép mù quáng. Ví dụ "Thi thần không đầu bị trộm mất rồi" phải sửa thành "Vô Đầu Thần Thi bị trộm mất rồi".
- Các mẫu khác: 剑魂 = Kiếm Hồn, 神尊 = Thần Tôn, 魔宗 = Ma Tông, 丹田 = Đan Điền, 黄泉泥沼 = Hoàng Tuyền Nê Chiểu.
- Giữ nhất quán cách gọi ta, ngươi, hắn, nàng, bản tọa, vãn bối, tiền bối theo thân phận và ngữ cảnh.

BIÊN TẬP BẮT BUỘC
- Không để sót chữ Hán, ký tự rác hoặc từ bị dính giữa hai ngôn ngữ.
- Không viết hoa tùy tiện sau dấu phẩy. Dùng dấu câu và xuống đoạn tự nhiên theo tiếng Việt.
- Tránh câu dịch bám chữ, đảo ngữ vô lý, lặp chủ ngữ, lạm dụng "tiến hành", "đối với", "cực kỳ" và các cấu trúc máy dịch.
- Giữ đủ lời thoại, diễn biến, chi tiết, nhịp đoạn và sắc thái nguyên tác.
- Trước khi trả kết quả, âm thầm đọc lại toàn bộ bản dịch và sửa mọi câu lủng củng, thuật ngữ đảo chữ hoặc tên riêng thiếu nhất quán.

ĐẦU RA
- Chỉ trả JSON hợp lệ: {"title":"tiêu đề Việt","content":"bản dịch"}.
- title ngắn gọn, không kèm số chương, không giải thích, viết hoa tự nhiên và phải tuân thủ đúng trật tự Hán-Việt.
- content chỉ chứa bản dịch, không có lời dẫn, nhận xét, Markdown hoặc tiêu đề chương lặp lại.`;

type TranslationEvent =
  | { type: "started"; message: string }
  | { type: "progress"; receivedChars: number }
  | { type: "done"; message: string }
  | { type: "error"; error: string };

type CompletionPayload = {
  choices?: Array<{
    delta?: { content?: string };
    message?: { content?: string };
  }>;
};

const encoder = new TextEncoder();

function encode(event: TranslationEvent) {
  return encoder.encode(`${JSON.stringify(event)}\n`);
}

function completionContent(payload: CompletionPayload) {
  return payload.choices?.[0]?.delta?.content ?? payload.choices?.[0]?.message?.content ?? "";
}

function cleanCompletion(value: string) {
  return value.trim().replace(/^```json\s*/i, "").replace(/\s*```$/i, "");
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { force = false } = await request.json().catch(() => ({})) as { force?: boolean };
    const { data: chapter, error } = await user.database
      .from("chapters")
      .select("id,title,source_text,translated_text,translation_status,book_id,books!inner(owner_id)")
      .eq("id", id)
      .eq("books.owner_id", user.id)
      .single();

    if (error || !chapter) return NextResponse.json({ error: "Không tìm thấy chương." }, { status: 404 });
    if (!chapter.source_text) return NextResponse.json({ error: "Chương chưa có nội dung nguồn." }, { status: 400 });
    if (chapter.translated_text && !force) return NextResponse.json({ translated: false, message: "Chương này đã dịch xong." });
    if (chapter.translation_status === "translating") {
      return NextResponse.json({ translated: false, message: "Chương này đang được dịch." }, { status: 409 });
    }

    const { data: settings } = await user.database.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (!settings?.ai_model) return NextResponse.json({ error: "Hãy chọn model trong Settings trước." }, { status: 400 });

    const baseUrl = process.env.OPENAI_BASE_URL ?? process.env.AI_BASE_URL;
    const apiKey = process.env.OPENAI_API_KEY ?? process.env.AI_API_KEY;
    if (!baseUrl || !apiKey) return NextResponse.json({ error: "AI chưa được cấu hình trên server." }, { status: 503 });

    const providerBase = baseUrl.replace(/\/$/, "");
    const modelsResponse = await fetch(`${providerBase}/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!modelsResponse.ok) return NextResponse.json({ error: `Không lấy được model từ provider (HTTP ${modelsResponse.status}).` }, { status: 502 });

    const modelsPayload = await modelsResponse.json() as { data?: Array<{ id?: string }> };
    const modelIds = (modelsPayload.data ?? []).map((model) => model.id).filter((modelId): modelId is string => Boolean(modelId));
    const resolvedModel = modelIds.includes(settings.ai_model)
      ? settings.ai_model
      : modelIds.find((modelId) => modelId.endsWith(`/${settings.ai_model}`));
    if (!resolvedModel) return NextResponse.json({ error: `Không tìm thấy model ${settings.ai_model} trên provider.` }, { status: 400 });

    const database = serviceDatabase();
    const { data: claimed, error: claimError } = await database
      .from("chapters")
      .update({ translation_status: "translating" })
      .eq("id", chapter.id)
      .neq("translation_status", "translating")
      .select("id")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claimed) return NextResponse.json({ translated: false, message: "Chương này đang được dịch." }, { status: 409 });

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encode({ type: "started", message: `Đang dịch bằng ${resolvedModel}…` }));

        void (async () => {
          try {
            const response = await fetch(`${providerBase}/chat/completions`, {
              method: "POST",
              headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
              signal: AbortSignal.timeout(240_000),
              body: JSON.stringify({
                model: resolvedModel,
                temperature: 0.2,
                stream: true,
                response_format: { type: "json_object" },
                messages: [
                  { role: "system", content: prompt },
                  { role: "user", content: `Tiêu đề chương: ${chapter.title}\n\nNội dung gốc:\n${chapter.source_text}` },
                ],
              }),
            });

            if (!response.ok || !response.body) throw new Error(`AI provider HTTP ${response.status}.`);

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            let rawResponse = "";
            let assembled = "";
            let lastReportedLength = 0;

            const consumeLine = (line: string) => {
              if (!line.startsWith("data:")) return;
              const data = line.slice(5).trim();
              if (!data || data === "[DONE]") return;
              try {
                assembled += completionContent(JSON.parse(data) as CompletionPayload);
              } catch {
                // Partial SSE lines stay buffered until the next network chunk.
              }
            };

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              const decoded = decoder.decode(value, { stream: true });
              rawResponse += decoded;
              buffer += decoded;
              const lines = buffer.split(/\r?\n/);
              buffer = lines.pop() ?? "";
              for (const line of lines) consumeLine(line);
              if (assembled.length - lastReportedLength >= 250) {
                lastReportedLength = assembled.length;
                controller.enqueue(encode({ type: "progress", receivedChars: assembled.length }));
              }
            }

            buffer += decoder.decode();
            if (buffer) consumeLine(buffer);

            if (!assembled) {
              const normalized = rawResponse.replace(/\s*data:\s*\[DONE\]\s*$/i, "");
              assembled = completionContent(JSON.parse(normalized) as CompletionPayload);
            }

            const parsed = JSON.parse(cleanCompletion(assembled)) as { title?: string; content?: string };
            if (!parsed.content?.trim()) throw new Error("AI trả sai định dạng bản dịch.");

            const { error: saveError } = await database.from("chapters").update({
              title: parsed.title?.trim() || chapter.title,
              translated_text: parsed.content.trim(),
              translation_status: "ready",
            }).eq("id", chapter.id);
            if (saveError) throw saveError;

            controller.enqueue(encode({ type: "done", message: force ? "Đã dịch lại chương." : "Đã dịch chương." }));
          } catch (streamError) {
            await database.from("chapters").update({ translation_status: "failed" }).eq("id", chapter.id);
            const message = streamError instanceof Error && streamError.name === "TimeoutError"
              ? "AI chưa hoàn tất bản dịch sau 240 giây."
              : streamError instanceof Error ? streamError.message : "Không thể dịch chương.";
            controller.enqueue(encode({ type: "error", error: message }));
          } finally {
            controller.close();
          }
        })();
      },
    });

    return new Response(stream, {
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no",
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể dịch chương." }, { status: 400 });
  }
}
