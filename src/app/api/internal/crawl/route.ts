import { NextRequest, NextResponse } from "next/server";

type CrawledChapter = { externalId: string; number: number | null; title: string; novelTitle: string; sourceUrl: string; sourceText: string; nextUrl: string | null };

export async function GET(request: NextRequest) {
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  if (!secret || request.headers.get("x-crawl-bridge-secret") !== secret) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const sourceUrl = new URL(request.nextUrl.searchParams.get("url") ?? "");
    if (sourceUrl.protocol !== "https:" || !["m.xsw.tw", "www.xsw.tw"].includes(sourceUrl.hostname)) return NextResponse.json({ error: "Nguồn không được hỗ trợ." }, { status: 400 });
    return NextResponse.json(await crawl(sourceUrl), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Nguồn không thể truy cập." }, { status: 502 });
  }
}

async function crawl(url: URL): Promise<CrawledChapter> {
  const directHtml = await fetchHtml(url.toString());
  const direct = parse(directHtml, url);
  if (direct) return direct;
  const fallbackHtml = await fetchHtml(`https://r.jina.ai/http://${url.hostname}${url.pathname}${url.search}`, { "x-return-format": "html" });
  const fallback = parse(fallbackHtml, url);
  if (!fallback) throw new Error(`Không đọc được nội dung hoặc liên kết chương từ nguồn (direct=${directHtml.length}, fallback=${fallbackHtml.length}).`);
  return fallback;
}

async function fetchHtml(input: string, headers: Record<string, string> = {}) {
  let response: Response;
  try { response = await fetch(input, { headers: { accept: "text/html", "user-agent": "TangThuCac/1.0 personal reader", ...headers }, cache: "no-store" }); }
  catch { return ""; }
  if (!response.ok) return "";
  const bytes = await response.arrayBuffer();
  try { return new TextDecoder("big5").decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

function parse(html: string, url: URL): CrawledChapter | null {
  const documentTitle = clean(first(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ?? "");
  const [title = "Chương chưa có tiêu đề", novelTitle = "Truyện chưa có tên"] = documentTitle.split("-").map(clean);
  const sourceText = clean(first(html, /id=["'](?:novelcontent|content|BookText|nr1)["'][^>]*>([\s\S]*?)<\/div>/i) ?? "");
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  if (!externalId || sourceText.length < 80) return null;
  const nextHref = first(html, /<a[^>]+id=["'](?:pb_next|pb_next1)["'][^>]*href=["']([^"']+)/i) ?? first(html, /<a[^>]+href=["']([^"']+)["'][^>]*>\s*下一章\s*<\/a>/i);
  return { externalId, number: Number(title.match(/第\s*(\d+)\s*章/)?.[1]) || null, title, novelTitle, sourceUrl: url.toString(), sourceText, nextUrl: nextHref ? new URL(nextHref, url).toString() : null };
}
function first(value: string, expression: RegExp) { return value.match(expression)?.[1] ?? null; }
function clean(value: string) { return value.replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim(); }
