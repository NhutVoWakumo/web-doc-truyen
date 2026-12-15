import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

const DEFAULT_REQUEST_LIMIT = 12;
const DEFAULT_CHAR_LIMIT = 120_000;
// Supabase stores this setting as a PostgreSQL integer; retain only its type limit.
const MAX_REQUEST_LIMIT = 2_147_483_647;
const MIN_CHAR_LIMIT = 1_000;
const MAX_CHAR_LIMIT = 5_000_000;
const DEFAULT_TRANSLATIONS_PER_CRON = 1;
const MAX_TRANSLATIONS_PER_CRON = 5;
const DEFAULT_TRANSLATION_MODE = "window" as const;
const DEFAULT_PREFETCH_CHAPTERS = 2;
const MAX_PREFETCH_CHAPTERS = 5;

type AppSettings = {
  ai_model: string | null;
  daily_request_limit: number | null;
  daily_input_char_limit: number | null;
  translations_per_cron: number | null;
  translation_mode: "window" | "continuous" | null;
  prefetch_chapters: number | null;
};

function asLimit(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} phải là số nguyên từ ${min.toLocaleString("vi-VN")} đến ${max.toLocaleString("vi-VN")}.`);
  }
  return value;
}

function vietnamToday() {
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export async function GET(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const modern = await user.database.from("app_settings").select("ai_model,daily_request_limit,daily_input_char_limit,translations_per_cron,translation_mode,prefetch_chapters").eq("owner_id", user.id).maybeSingle();
    // A Vercel deploy may arrive milliseconds before the manually-applied
    // Supabase migration. Keep Settings readable with the old defaults during
    // that narrow window; saving the new mode still requires the migration.
    const legacy = modern.error
      ? await user.database.from("app_settings").select("ai_model,daily_request_limit,daily_input_char_limit,translations_per_cron").eq("owner_id", user.id).maybeSingle()
      : null;
    if (modern.error && legacy?.error) throw modern.error;
    const config = (modern.data ?? legacy?.data) as AppSettings | null;
    const { data: usage, error: usageError } = await user.database.from("ai_daily_usage").select("request_count,input_chars,prompt_tokens,completion_tokens,total_tokens,token_usage_request_count").eq("owner_id", user.id).eq("usage_date", vietnamToday()).maybeSingle();
    if (usageError) throw usageError;
    // The endpoint has already authenticated the reader and model IDs are
    // non-sensitive. Read the Worker-owned cache with the server role so a
    // browser/RLS refresh hiccup never makes Settings claim that no model is
    // configured while translations are otherwise available.
    const { count, error: modelsError } = await serviceDatabase().from("provider_models").select("id", { count: "exact", head: true });
    if (modelsError) throw modelsError;
    const requestsLimit = config?.daily_request_limit ?? DEFAULT_REQUEST_LIMIT;
    const sourceCharsLimit = config?.daily_input_char_limit ?? DEFAULT_CHAR_LIMIT;
    const requestsUsed = usage?.request_count ?? 0;
    const sourceCharsUsed = usage?.input_chars ?? 0;
    const promptTokens = usage?.prompt_tokens ?? 0;
    const completionTokens = usage?.completion_tokens ?? 0;
    const totalTokens = usage?.total_tokens ?? 0;
    const tokenUsageRequestCount = usage?.token_usage_request_count ?? 0;
    return NextResponse.json({ configured: Boolean(count), model: config?.ai_model ?? null, translationsPerCron: config?.translations_per_cron ?? DEFAULT_TRANSLATIONS_PER_CRON, translationMode: config?.translation_mode ?? DEFAULT_TRANSLATION_MODE, prefetchChapters: config?.prefetch_chapters ?? DEFAULT_PREFETCH_CHAPTERS, budget: { requestsUsed, requestsLimit, sourceCharsUsed, sourceCharsLimit, promptTokens, completionTokens, totalTokens, tokenUsageRequestCount, remainingSourceChars: Math.max(0, sourceCharsLimit - sourceCharsUsed), reached: requestsUsed >= requestsLimit || sourceCharsUsed >= sourceCharsLimit } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể tải Settings." }, { status: 401 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { model, dailyRequestLimit, dailyInputCharLimit, translationsPerCron, translationMode, prefetchChapters } = await request.json() as { model?: string; dailyRequestLimit?: unknown; dailyInputCharLimit?: unknown; translationsPerCron?: unknown; translationMode?: unknown; prefetchChapters?: unknown };
    const requestLimit = asLimit(dailyRequestLimit ?? DEFAULT_REQUEST_LIMIT, 1, MAX_REQUEST_LIMIT, "Số lượt dịch mỗi ngày");
    const charLimit = asLimit(dailyInputCharLimit ?? DEFAULT_CHAR_LIMIT, MIN_CHAR_LIMIT, MAX_CHAR_LIMIT, "Ngân sách ký tự mỗi ngày");
    const batchLimit = asLimit(translationsPerCron ?? DEFAULT_TRANSLATIONS_PER_CRON, 1, MAX_TRANSLATIONS_PER_CRON, "Số chương mỗi lần Worker chạy");
    const mode = translationMode === "continuous" ? "continuous" : translationMode === "window" || translationMode == null ? "window" : (() => { throw new Error("Chế độ dịch không hợp lệ."); })();
    const prefetch = asLimit(prefetchChapters ?? DEFAULT_PREFETCH_CHAPTERS, 1, MAX_PREFETCH_CHAPTERS, "Số chương dịch trước");
    if (model) {
      const { data: available } = await serviceDatabase().from("provider_models").select("id").eq("id", model).maybeSingle();
      if (!available) return NextResponse.json({ error: "Model không có trong danh sách Worker đã đồng bộ. Hãy chờ lần chạy kế tiếp." }, { status: 400 });
    }
    const { data: current, error: currentError } = await user.database.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (currentError) throw currentError;
    const modelToSave = model || current?.ai_model || null;
    const { error } = await user.database.from("app_settings").upsert({ owner_id: user.id, ai_model: modelToSave, daily_request_limit: requestLimit, daily_input_char_limit: charLimit, translations_per_cron: batchLimit, translation_mode: mode, prefetch_chapters: prefetch, updated_at: new Date().toISOString() });
    if (error) throw error;
    await resumeBudgetDeferredJobs(user.id);
    await triggerWorker();
    return NextResponse.json({ model: modelToSave, dailyRequestLimit: requestLimit, dailyInputCharLimit: charLimit, translationsPerCron: batchLimit, translationMode: mode, prefetchChapters: prefetch });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lưu Settings." }, { status: 400 });
  }
}

async function resumeBudgetDeferredJobs(userId: string) {
  const database = serviceDatabase();
  const { data: books, error: bookError } = await database.from("books").select("id").eq("owner_id", userId);
  if (bookError || !books?.length) return;
  const { data: chapters, error: chapterError } = await database.from("chapters").select("id").in("book_id", books.map((book) => book.id));
  if (chapterError || !chapters?.length) return;
  const chapterIds = chapters.map((chapter) => chapter.id);
  const { data: jobs, error: jobError } = await database.from("translation_jobs").select("id,chapter_id").in("chapter_id", chapterIds).eq("status", "queued").ilike("error_message", "Đã chạm ngân sách AI hôm nay%");
  if (jobError || !jobs?.length) return;
  const now = new Date().toISOString();
  const { error: wakeError } = await database.from("translation_jobs").update({ next_run_at: now, attempts: 0, locked_at: null, error_message: null }).in("id", jobs.map((job) => job.id));
  if (wakeError) throw wakeError;
  const { error: chapterWakeError } = await database.from("chapters").update({ translation_status: "queued", translation_error: null }).in("id", jobs.map((job) => job.chapter_id)).is("translated_text", null);
  if (chapterWakeError) throw chapterWakeError;
}

async function triggerWorker() {
  const signupUrl = process.env.WORKER_SIGNUP_URL;
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  if (!signupUrl || !secret) return;
  const endpoint = new URL(signupUrl);
  endpoint.pathname = "/run";
  endpoint.search = "";
  await fetch(endpoint, { method: "POST", headers: { "x-crawl-bridge-secret": secret }, cache: "no-store", signal: AbortSignal.timeout(4_000) }).catch(() => null);
}
