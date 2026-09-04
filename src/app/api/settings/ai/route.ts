import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

const DEFAULT_REQUEST_LIMIT = 12;
const DEFAULT_CHAR_LIMIT = 120_000;
const MAX_REQUEST_LIMIT = 500;
const MIN_CHAR_LIMIT = 1_000;
const MAX_CHAR_LIMIT = 5_000_000;
const DEFAULT_TRANSLATIONS_PER_CRON = 1;
const MAX_TRANSLATIONS_PER_CRON = 3;

type AppSettings = {
  ai_model: string | null;
  daily_request_limit: number | null;
  daily_input_char_limit: number | null;
  translations_per_cron: number | null;
};

function asLimit(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} phải là số nguyên từ ${min.toLocaleString("vi-VN")} đến ${max.toLocaleString("vi-VN")}.`);
  }
  return value;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { data, error } = await user.database.from("app_settings").select("ai_model,daily_request_limit,daily_input_char_limit,translations_per_cron").eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    const config = data as AppSettings | null;
    const { data: usage, error: usageError } = await user.database.from("ai_daily_usage").select("request_count,input_chars").eq("owner_id", user.id).eq("usage_date", new Date().toISOString().slice(0, 10)).maybeSingle();
    if (usageError) throw usageError;
    const { count, error: modelsError } = await user.database.from("provider_models").select("id", { count: "exact", head: true });
    if (modelsError) throw modelsError;
    const requestsLimit = config?.daily_request_limit ?? DEFAULT_REQUEST_LIMIT;
    const sourceCharsLimit = config?.daily_input_char_limit ?? DEFAULT_CHAR_LIMIT;
    const requestsUsed = usage?.request_count ?? 0;
    const sourceCharsUsed = usage?.input_chars ?? 0;
    return NextResponse.json({ configured: Boolean(count), model: config?.ai_model ?? null, translationsPerCron: config?.translations_per_cron ?? DEFAULT_TRANSLATIONS_PER_CRON, budget: { requestsUsed, requestsLimit, sourceCharsUsed, sourceCharsLimit, remainingSourceChars: Math.max(0, sourceCharsLimit - sourceCharsUsed), reached: requestsUsed >= requestsLimit || sourceCharsUsed >= sourceCharsLimit } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể tải Settings." }, { status: 401 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { model, dailyRequestLimit, dailyInputCharLimit, translationsPerCron } = await request.json() as { model?: string; dailyRequestLimit?: unknown; dailyInputCharLimit?: unknown; translationsPerCron?: unknown };
    if (!model) return NextResponse.json({ error: "Hãy chọn model." }, { status: 400 });
    const requestLimit = asLimit(dailyRequestLimit ?? DEFAULT_REQUEST_LIMIT, 1, MAX_REQUEST_LIMIT, "Số lượt dịch mỗi ngày");
    const charLimit = asLimit(dailyInputCharLimit ?? DEFAULT_CHAR_LIMIT, MIN_CHAR_LIMIT, MAX_CHAR_LIMIT, "Ngân sách ký tự mỗi ngày");
    const batchLimit = asLimit(translationsPerCron ?? DEFAULT_TRANSLATIONS_PER_CRON, 1, MAX_TRANSLATIONS_PER_CRON, "Số chương mỗi lần Worker chạy");
    const { data: available } = await user.database.from("provider_models").select("id").eq("id", model).maybeSingle();
    if (!available) return NextResponse.json({ error: "Model không có trong danh sách Worker đã đồng bộ. Hãy chờ lần chạy kế tiếp." }, { status: 400 });
    const { error } = await user.database.from("app_settings").upsert({ owner_id: user.id, ai_model: model, daily_request_limit: requestLimit, daily_input_char_limit: charLimit, translations_per_cron: batchLimit, updated_at: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ model, dailyRequestLimit: requestLimit, dailyInputCharLimit: charLimit, translationsPerCron: batchLimit });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lưu Settings." }, { status: 400 });
  }
}
