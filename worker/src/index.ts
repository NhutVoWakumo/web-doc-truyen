interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  AI_BASE_URL: string;
  AI_API_KEY: string;
  SIGNUP_SECRET: string;
  AI_SAFETY_MODE?: string;
}
interface ScheduledEvent { readonly cron: string; readonly scheduledTime: number; }
interface ExecutionContext { waitUntil(promise: Promise<unknown>): void; }

type CrawlJob = { id: string; book_id: string; kind: "import" | "prefetch"; start_url: string | null; max_chapters: number; attempts: number };
type TranslationJob = { id: string; chapter_id: string; attempts: number };
type Chapter = { externalId: string; number: number | null; title: string; novelTitle: string; sourceUrl: string; sourceText: string; contentHash: string; nextUrl: string | null };
class NonRetriableError extends Error {}
type SafetyLimits = { requestsPerDay: number; charsPerDay: number; charsPerChapter: number; translationsPerCron: number };
function safetyLimits(env: Env): SafetyLimits {
  // Strict is the default for initial QC. Change only this Worker variable to `normal` later.
  return env.AI_SAFETY_MODE === "normal"
    ? { requestsPerDay: 120, charsPerDay: 1_200_000, charsPerChapter: 80_000, translationsPerCron: 3 }
    : { requestsPerDay: 12, charsPerDay: 120_000, charsPerChapter: 24_000, translationsPerCron: 1 };
}

const xianxiaPrompt = `Bạn là dịch giả tiểu thuyết huyền huyễn, tu tiên Trung Quốc sang tiếng Việt.
Giữ nguyên diễn biến, không lược bỏ, không thêm chi tiết. Dịch tự nhiên như truyện Việt hiện đại.
Giữ nhất quán tên riêng, tông môn, pháp bảo và cảnh giới. Dùng thuật ngữ quen thuộc như Luyện Khí, Trúc Cơ, Kim Đan, Nguyên Anh khi phù hợp.
Giữ đoạn thoại, nhịp hành động và dấu câu. Chỉ trả về bản dịch, không bình luận hay giải thích.`;

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/signup" || request.method !== "POST") return new Response("Not found", { status: 404 });
    return signup(request, env);
  },
  async scheduled(_event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runQueue(env));
  },
};

export default worker;

async function signup(request: Request, env: Env) {
  try {
    const { email, password, secretCode } = await request.json() as { email?: string; password?: string; secretCode?: string };
    const normalizedEmail = email?.trim().toLowerCase();
    if (!normalizedEmail || !password || !secretCode) return json({ error: "Điền đủ email, mật khẩu và secret code." }, 400);
    if (!constantTimeEqual(secretCode, env.SIGNUP_SECRET)) return json({ error: "Secret code không hợp lệ." }, 403);
    if (password.length < 10) return json({ error: "Mật khẩu cần ít nhất 10 ký tự." }, 400);
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users`, {
      method: "POST", headers: adminHeaders(env), body: JSON.stringify({ email: normalizedEmail, password, email_confirm: true }),
    });
    const data = await response.json() as { id?: string; msg?: string; message?: string };
    if (!response.ok || !data.id) return json({ error: data.msg ?? data.message ?? "Không thể tạo tài khoản." }, response.status === 422 ? 409 : 400);
    await rest(env, "/rest/v1/app_users", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ user_id: data.id, enabled: true }) });
    return json({ ok: true });
  } catch {
    return json({ error: "Không thể tạo tài khoản." }, 400);
  }
}

async function runQueue(env: Env) {
  const limits = safetyLimits(env);
  await refreshModels(env).catch((error) => console.error("Model refresh failed", error instanceof Error ? error.message : "Unknown provider error"));
  for (let count = 0; count < 1; count += 1) {
    const [job] = await rpc<CrawlJob[]>(env, "claim_crawl_job");
    if (!job) break;
    await processCrawlJob(env, job).catch((error) => handleFailure(env, "crawl_jobs", job.id, job.attempts, error));
  }
  // The strict test mode processes just one translation per cron.
  for (let count = 0; count < limits.translationsPerCron; count += 1) {
    const [job] = await rpc<TranslationJob[]>(env, "claim_translation_job");
    if (!job) break;
    await processTranslationJob(env, job).catch((error) => handleFailure(env, "translation_jobs", job.id, job.attempts, error));
  }
}

async function processCrawlJob(env: Env, job: CrawlJob) {
  let startUrl = job.start_url;
  if (job.kind === "prefetch") {
    const latest = await rest<{ source_url: string }[]>(env, `/rest/v1/chapters?book_id=eq.${job.book_id}&select=source_url&order=chapter_number.desc.nullslast&limit=1`);
    if (!latest[0]) throw new Error("Truyện chưa có chương để lấy tiếp.");
    startUrl = (await crawlChapter(latest[0].source_url)).nextUrl;
  }
  if (!startUrl) throw new Error("Không tìm được liên kết chương kế tiếp từ nguồn.");
  const chapters: Chapter[] = [];
  let next: string | null = startUrl;
  while (next && chapters.length < job.max_chapters) {
    const chapter = await crawlChapter(next);
    chapters.push(chapter);
    next = chapter.nextUrl;
  }
  if (!chapters.length) throw new Error("Nguồn không trả về chương mới.");
  await rest(env, "/rest/v1/chapters?on_conflict=book_id,external_id", {
    method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify(chapters.map((chapter) => ({ book_id: job.book_id, external_id: chapter.externalId, chapter_number: chapter.number, title: chapter.title, source_url: chapter.sourceUrl, source_text: chapter.sourceText, content_hash: chapter.contentHash, translation_status: "queued" }))),
  });
  if (job.kind === "import") await rest(env, `/rest/v1/books?id=eq.${job.book_id}`, { method: "PATCH", body: JSON.stringify({ title: chapters[0].novelTitle, last_read_external_id: chapters[0].externalId, last_read_number: chapters[0].number, updated_at: new Date().toISOString() }) });
  const [book] = await rest<{ owner_id: string }[]>(env, `/rest/v1/books?id=eq.${job.book_id}&select=owner_id`);
  const [settings] = book ? await rest<{ ai_model: string | null }[]>(env, `/rest/v1/app_settings?owner_id=eq.${book.owner_id}&select=ai_model`) : [];
  if (settings?.ai_model) {
    const inserted = await rest<{ id: string; translated_text: string | null }[]>(env, `/rest/v1/chapters?book_id=eq.${job.book_id}&select=id,translated_text`);
    const needsTranslation = inserted.filter((chapter) => !chapter.translated_text).map((chapter) => ({ chapter_id: chapter.id }));
    if (needsTranslation.length) await rest(env, "/rest/v1/translation_jobs?on_conflict=chapter_id", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify(needsTranslation) });
  }
  await done(env, "crawl_jobs", job.id);
}

async function processTranslationJob(env: Env, job: TranslationJob) {
  const limits = safetyLimits(env);
  const [chapter] = await rest<{ id: string; title: string; source_text: string | null; translated_text: string | null; book_id: string }[]>(env, `/rest/v1/chapters?id=eq.${job.chapter_id}&select=id,title,source_text,translated_text,book_id`);
  if (!chapter || chapter.translated_text) return done(env, "translation_jobs", job.id);
  if (!chapter.source_text) throw new NonRetriableError("Chương không có nội dung nguồn.");
  if (chapter.source_text.length > limits.charsPerChapter) throw new NonRetriableError("Chương quá dài so với giới hạn an toàn; không gọi AI.");
  const [book] = await rest<{ owner_id: string }[]>(env, `/rest/v1/books?id=eq.${chapter.book_id}&select=owner_id`);
  const [settings] = book ? await rest<{ ai_model: string | null }[]>(env, `/rest/v1/app_settings?owner_id=eq.${book.owner_id}&select=ai_model`) : [];
  if (!settings?.ai_model) throw new NonRetriableError("Chưa chọn model dịch.");
  const [model] = await rest<{ id: string }[]>(env, `/rest/v1/provider_models?id=eq.${encodeURIComponent(settings.ai_model)}&select=id`);
  if (!model) throw new NonRetriableError("Model đã chọn không còn trong cache của provider.");
  const reserved = await rpc<boolean>(env, "reserve_ai_budget", { p_owner_id: book.owner_id, p_input_chars: chapter.source_text.length, p_request_limit: limits.requestsPerDay, p_char_limit: limits.charsPerDay, p_chapter_limit: limits.charsPerChapter });
  if (!reserved) return deferForBudget(env, job.id);
  const ai = await fetch(`${env.AI_BASE_URL.replace(/\/$/, "")}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${env.AI_API_KEY}` }, body: JSON.stringify({ model: settings.ai_model, temperature: 0.3, max_completion_tokens: 3000, messages: [{ role: "system", content: xianxiaPrompt }, { role: "user", content: `Tiêu đề chương:\n${chapter.title}\n\nNội dung gốc:\n${chapter.source_text}` }] }) });
  if (!ai.ok) throw new Error(`AI provider HTTP ${ai.status}.`);
  const payload = await ai.json() as { choices?: Array<{ message?: { content?: string } }> };
  const translated = payload.choices?.[0]?.message?.content?.trim();
  if (!translated) throw new Error("AI provider không trả bản dịch.");
  await rest(env, `/rest/v1/chapters?id=eq.${chapter.id}`, { method: "PATCH", body: JSON.stringify({ translated_text: translated, translation_status: "ready" }) });
  await done(env, "translation_jobs", job.id);
}

async function refreshModels(env: Env) {
  const response = await fetch(`${env.AI_BASE_URL.replace(/\/$/, "")}/models`, { headers: { authorization: `Bearer ${env.AI_API_KEY}` } });
  if (!response.ok) throw new Error("Không thể đồng bộ model.");
  const payload = await response.json() as { data?: Array<{ id?: string }> };
  const models = (payload.data ?? []).map((model) => model.id).filter((id): id is string => Boolean(id));
  if (!models.length) return;
  await rest(env, "/rest/v1/provider_models", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(models.map((id) => ({ id, refreshed_at: new Date().toISOString() }))) });
}

async function crawlChapter(sourceUrl: string): Promise<Chapter> {
  const url = new URL(sourceUrl);
  if (url.protocol !== "https:" || !["m.xsw.tw", "www.xsw.tw"].includes(url.hostname)) throw new Error("Nguồn không được hỗ trợ.");
  let html = "";
  try { const response = await fetch(url, { headers: { "user-agent": "TangThuCac/1.0 personal reader", accept: "text/html" } }); if (!response.ok) throw new Error(); html = await response.text(); }
  catch {
    // The Reader's default Markdown omits site navigation. Request sanitized HTML
    // so the normal parser can retain the next-chapter link when the source blocks
    // Cloudflare's egress IP.
    const response = await fetch(`https://r.jina.ai/${url.protocol}//${url.hostname}${url.pathname}${url.search}`, {
      headers: { "x-return-format": "html" },
    });
    if (!response.ok) throw new Error("Nguồn không thể truy cập.");
    html = await response.text();
  }
  const title = clean(first(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i) ?? first(html, /^Title:\s*(.+)$/m) ?? "Chương chưa có tiêu đề");
  const content = clean(first(html, /id=["'](?:novelcontent|content|BookText)["'][^>]*>([\s\S]*?)<\/div>/i) ?? html.split(/^Markdown Content:\s*$/m)[1] ?? "");
  if (content.length < 80) throw new Error("Không đọc được nội dung chương.");
  const nextHref = first(html, /<a[^>]+href=["']([^"']+)["'][^>]*>\s*下一章\s*<\/a>/i);
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  if (!externalId) throw new Error("Không xác định mã chương.");
  return { externalId, number: Number(title.match(/第\s*(\d+)\s*章/)?.[1]) || null, title, novelTitle: clean(first(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ?? "Truyện chưa có tên").split("-").slice(-1)[0] || "Truyện chưa có tên", sourceUrl: url.toString(), sourceText: content, contentHash: await sha256(content), nextUrl: nextHref ? new URL(nextHref, url).toString() : null };
}

function first(value: string, expression: RegExp) { return value.match(expression)?.[1] ?? null; }
function clean(value: string) { return value.replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim(); }
async function sha256(value: string) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)))].map((byte) => byte.toString(16).padStart(2, "0")).join(""); }
function constantTimeEqual(left: string, right: string) { const a = new TextEncoder().encode(left); const b = new TextEncoder().encode(right); if (!a.length || !b.length) return false; let diff = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i += 1) diff |= (a[i % a.length] ?? 0) ^ (b[i % b.length] ?? 0); return diff === 0; }
function adminHeaders(env: Env) { return { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, "content-type": "application/json" }; }
async function rest<T = unknown>(env: Env, path: string, init: RequestInit = {}) {
  const response = await fetch(`${env.SUPABASE_URL}${path}`, { ...init, headers: { ...adminHeaders(env), ...init.headers } });
  const text = await response.text();
  // A short PostgREST error is sufficient to diagnose schema/RPC issues. Secrets
  // only live in request headers, never in this response or log line.
  if (!response.ok) throw new Error(`Supabase HTTP ${response.status}: ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}
async function rpc<T>(env: Env, name: string, body: unknown = {}) { return rest<T>(env, `/rest/v1/rpc/${name}`, { method: "POST", body: JSON.stringify(body) }); }
async function done(env: Env, table: string, id: string) { await rest(env, `/rest/v1/${table}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status: "done", finished_at: new Date().toISOString(), locked_at: null, error_message: null }) }); }
async function retry(env: Env, table: string, id: string, attempts: number, error: unknown) { const failed = attempts >= 4; const next = new Date(Date.now() + Math.min(60, 2 ** attempts) * 60_000).toISOString(); await rest(env, `/rest/v1/${table}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status: failed ? "failed" : "queued", next_run_at: next, locked_at: null, error_message: error instanceof Error ? error.message.slice(0, 500) : "Worker lỗi." }) }); }
async function handleFailure(env: Env, table: string, id: string, attempts: number, error: unknown) { if (error instanceof NonRetriableError) return rest(env, `/rest/v1/${table}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status: "failed", finished_at: new Date().toISOString(), locked_at: null, error_message: error.message.slice(0, 500) }) }); return retry(env, table, id, attempts, error); }
async function deferForBudget(env: Env, id: string) { const tomorrow = new Date(); tomorrow.setUTCHours(24, 5, 0, 0); await rest(env, `/rest/v1/translation_jobs?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ status: "queued", attempts: 0, next_run_at: tomorrow.toISOString(), locked_at: null, error_message: "Đã chạm giới hạn AI an toàn trong ngày; tự thử lại ngày mai." }) }); }
function json(value: unknown, status = 200) { return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } }); }
