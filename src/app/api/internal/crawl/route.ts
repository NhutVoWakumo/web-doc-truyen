import { NextRequest, NextResponse } from "next/server";

type CrawledChapter = { externalId: string; number: number | null; title: string; novelTitle: string; sourceUrl: string; sourceText: string; nextUrl: string | null };
const XSW_HOSTS = new Set(["m.xsw.tw", "www.xsw.tw"]);
const PIAOTIA_HOSTS = new Set(["www.piaotia.com", "piaotia.com"]);

export async function GET(request: NextRequest) {
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  if (!secret || request.headers.get("x-crawl-bridge-secret") !== secret) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const sourceUrl = new URL(request.nextUrl.searchParams.get("url") ?? "");
    if (!isSupportedSource(sourceUrl)) return NextResponse.json({ error: "Nguồn không được hỗ trợ." }, { status: 400 });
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
  const declaredContentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const charset = new TextDecoder("windows-1252").decode(bytes).match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]?.toLowerCase();
  // Jina returns UTF-8 HTML but faithfully preserves Piaotia's old gb2312
  // meta tag. Trust the transport charset for the proxy response; otherwise
  // we decode its valid HTML into mojibake and lose both the title and body.
  const isJinaFallback = new URL(response.url).hostname === "r.jina.ai";
  const encoding = isJinaFallback || /charset=utf-?8/.test(declaredContentType)
    ? "utf-8"
    : charset === "gb2312" || charset === "gbk" ? "gb18030" : charset === "big5" ? "big5" : "utf-8";
  try { return new TextDecoder(encoding).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
}

function parse(html: string, url: URL): CrawledChapter | null {
  if (PIAOTIA_HOSTS.has(url.hostname)) return parsePiaotia(html, url);
  const documentTitle = clean(first(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ?? "");
  const [title = "Chương chưa có tiêu đề", novelTitle = "Truyện chưa có tên"] = documentTitle.split("-").map(clean);
  const sourceText = clean(first(html, /id=["'](?:novelcontent|content|BookText|nr1)["'][^>]*>([\s\S]*?)<\/div>/i) ?? "");
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  if (!externalId || sourceText.length < 80) return null;
  const nextHref = first(html, /<a[^>]+id=["'](?:pb_next|pb_next1)["'][^>]*href=["']([^"']+)/i) ?? first(html, /<a[^>]+href=["']([^"']+)["'][^>]*>\s*下一章\s*<\/a>/i);
  return { externalId, number: Number(title.match(/第\s*(\d+)\s*章/)?.[1]) || null, title, novelTitle, sourceUrl: url.toString(), sourceText, nextUrl: nextHref ? new URL(nextHref, url).toString() : null };
}

function parsePiaotia(html: string, url: URL): CrawledChapter | null {
  // A proxy can preserve the body while rewriting one of these metadata
  // elements. Search h1, document title, then raw page independently;
  // never persist a placeholder title just because a body happened to arrive.
  const heading = clean(first(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i) ?? "");
  const documentTitle = clean(first(html, /<title[^>]*>([\s\S]*?)<\/title>/i) ?? "");
  const chapterMatch = [heading, documentTitle]
    // A Chinese title can itself contain a comma. Only PT文学 is portal
    // metadata; do not cut prose title at its first punctuation mark.
    .map((value) => value.match(/第\s*(\d+)\s*章\s*(.+?)(?:,PT文学\s*$|$)/))
    .find((match): match is RegExpMatchArray => Boolean(match));
  const titleSource = chapterMatch ? [heading, documentTitle].find((value) => value.includes(chapterMatch[0])) ?? documentTitle : "";
  const number = chapterMatch ? Number(chapterMatch[1]) : null;
  const title = chapterMatch ? `第${number}章${chapterMatch[2] ? ` ${chapterMatch[2].trim()}` : ""}` : "";
  const novelTitle = clean(titleSource.slice(0, chapterMatch?.index ?? 0).replace(/[\s,，]+$/, "")) || "Truyện chưa có tên";
  // Piaotia puts the chapter body directly after its final advertising table,
  // rather than in a semantic content container.
  const sourceText = piaotiaBody(first(html, /<\/table>\s*<br\s*\/?>([\s\S]*?)<\/div>\s*<!--/i) ?? "");
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  const nextHref = first(html, /\bnext_page\s*=\s*["']([^"']+)/i) ?? first(html, /<a[^>]+href=["']([^"']+)["'][^>]*>\s*下一章\s*<\/a>/i);
  if (!externalId || !title || sourceText.length < 80) return null;
  return { externalId, number, title, novelTitle, sourceUrl: url.toString(), sourceText, nextUrl: nextHref ? new URL(nextHref, url).toString() : null };
}

function isSupportedSource(url: URL) {
  if (url.protocol !== "https:") return false;
  if (XSW_HOSTS.has(url.hostname)) return /^\/\d+\/\d+\.html$/.test(url.pathname);
  if (PIAOTIA_HOSTS.has(url.hostname)) return /^\/html\/\d+\/\d+\/\d+\.html$/.test(url.pathname);
  return false;
}
function first(value: string, expression: RegExp) { return value.match(expression)?.[1] ?? null; }
function clean(value: string) { return value.replace(/<[^>]+>/g, "\n").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n\n").trim(); }

// Piaotia appends its keyboard-navigation/book-shelf controls inside the same
// container as the prose. Stop at that stable boundary before stripping HTML;
// otherwise those controls become ordinary paragraphs and get sent to AI.
function piaotiaBody(markup: string) {
  const boundary = /(?:[（(]\s*(?:快捷键|快换键)|(?:^|<br\s*\/?>(?:\s|&nbsp;|&#160;)*)上一章(?:\s|<|\|))/i;
  const index = markup.search(boundary);
  return clean(index >= 0 ? markup.slice(0, index) : markup);
}
