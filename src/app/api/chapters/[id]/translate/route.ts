import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 300;

const prompt = `Bạn là dịch giả kiêm biên tập viên chuyên tiểu thuyết huyền huyễn, tu tiên Trung Quốc. Dịch như một bản truyện Việt đã được biên tập kỹ, không phải bản dịch thô.

NGUYÊN TẮC KHÔNG ĐƯỢC VI PHẠM
- Dịch đủ 100% nội dung: mọi câu, lời thoại, hành động, tên riêng, số lượng, thời gian, phủ định, chuyển cảnh và xuống đoạn. Không tóm tắt, không lược bỏ, không thêm tình tiết, không gộp nhiều đoạn thành một.
- Đầu ra tuyệt đối không được chứa bất kỳ chữ Hán nào, kể cả xen trong tên riêng, câu trích, ngoặc hoặc tiêu đề. Nếu gặp tên chưa biết, chuyển sang âm Hán-Việt hoặc diễn đạt tiếng Việt theo ngữ cảnh; không giữ nguyên chữ Trung.
- Không bám từng chữ. Sắp xếp lại câu Trung Quốc thành tiếng Việt tự nhiên; được tách câu dài để rõ nghĩa nhưng không làm thay đổi quan hệ nguyên nhân, thời gian, chủ thể hay mức độ.

GIỌNG VĂN
- Thân thiện với người đọc truyện mạng nhưng sắc sảo, có nhịp và khí chất tiên hiệp. Câu chiến đấu gọn, mạnh; đối thoại đúng vai vế và không diễn giải lê thê.
- Dùng đại từ nhất quán theo quan hệ nhân vật: ta, ngươi, hắn, nàng, bản tọa, vãn bối, tiền bối. Không đổi xưng hô tùy tiện giữa các câu.
- Tránh văn máy dịch: câu đảo ngữ vô lý, lặp chủ ngữ, lạm dụng "tiến hành", "đối với", "cực kỳ", "mang theo", "một hồi" và viết hoa tùy tiện sau dấu phẩy.

THUẬT NGỮ, TÊN RIÊNG VÀ THỨ TỰ HÁN-VIỆT
- Tên người, địa danh, tông môn, công pháp, pháp bảo, cảnh giới và danh xưng dùng âm Hán-Việt nhất quán khi phù hợp.
- Giữ đúng thứ tự thành tố của từ ghép nguyên tác. Không tự đảo danh từ với bổ nghĩa chỉ vì nghe giống tiếng Việt.
- Mẫu bắt buộc: 神尸 = Thần Thi; 无头神尸 = Vô Đầu Thần Thi; 尸神 = Thi Thần; 剑魂 = Kiếm Hồn; 神尊 = Thần Tôn; 魔宗 = Ma Tông; 丹田 = Đan Điền; 黄泉泥沼 = Hoàng Tuyền Nê Chiểu.
- Nếu gặp bản dịch cũ sai như "Thi thần không đầu", phải sửa theo nguyên tác thành "Vô Đầu Thần Thi". Chỉ dùng "Thi Thần" khi nguyên tác thực sự là 尸神.

TỰ BIÊN TẬP TRƯỚC KHI TRẢ KẾT QUẢ
1. Đối chiếu từ đầu đến cuối để chắc mọi đoạn nguồn đều có mặt trong bản dịch.
2. Quét lại toàn bộ title và content: không còn chữ Hán, ký tự rác, tên dịch nửa Trung nửa Việt hay Markdown.
3. Rà lại thuật ngữ lặp lại, thứ tự Hán-Việt, đại từ và các câu nghe ngược hoặc cứng. Sửa thành văn xuôi Việt tự nhiên trước khi xuất.

ĐẦU RA
- Chỉ trả JSON hợp lệ: {"title":"tiêu đề Việt","content":"bản dịch"}.
- title là tiêu đề Việt hoàn chỉnh, không có số chương, không giải thích và không chứa chữ Hán.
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

const hanzi = /[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/u;

function validateTranslation(title: string, content: string, sourceText: string) {
  if (hanzi.test(title) || hanzi.test(content)) {
    throw new Error("AI còn để sót chữ Hán trong bản dịch. Bản nháp không được lưu.");
  }

  const sourceLength = sourceText.replace(/\s/g, "").length;
  const translationLength = content.replace(/\s/g, "").length;
  if (sourceLength >= 500 && translationLength < sourceLength * 0.35) {
    throw new Error("Bản dịch ngắn bất thường, có thể đã bị lược đoạn. Bản nháp không được lưu.");
  }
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
            const translatedTitle = parsed.title?.trim();
            const translatedContent = parsed.content?.trim();
            if (!translatedTitle || !translatedContent) throw new Error("AI trả thiếu tiêu đề hoặc nội dung bản dịch.");
            validateTranslation(translatedTitle, translatedContent, chapter.source_text);

            const { error: saveError } = await database.from("chapters").update({
              title: translatedTitle,
              translated_text: translatedContent,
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
