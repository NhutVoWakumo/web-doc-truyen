import * as cheerio from "cheerio";
import { createHash } from "node:crypto";

const XSW_HOSTS = new Set(["m.xsw.tw", "www.xsw.tw"]);
const PIAOTIA_HOSTS = new Set(["www.piaotia.com", "piaotia.com"]);

export type CrawledChapter = {
  novelTitle: string;
  externalId: string;
  number: number | null;
  title: string;
  sourceUrl: string;
  sourceText: string;
  contentHash: string;
  nextChapterUrl: string | null;
};

export function assertSupportedSource(rawUrl: string) {
  const url = new URL(rawUrl);
  const isXsw = XSW_HOSTS.has(url.hostname) && /^\/\d+\/\d+\.html$/.test(url.pathname);
  const isPiaotia = PIAOTIA_HOSTS.has(url.hostname) && /^\/html\/\d+\/\d+\/\d+\.html$/.test(url.pathname);
  if (url.protocol !== "https:" || (!isXsw && !isPiaotia)) {
    throw new Error("Chỉ nhận URL chương HTTPS từ m.xsw.tw hoặc Piaotia.");
  }
  return url;
}

export async function crawlChapter(rawUrl: string): Promise<CrawledChapter> {
  const url = assertSupportedSource(rawUrl);
  const source = await fetchSource(url);
  if (source.kind === "reader") return chapterFromReader(url, source.markdown);

  const html = source.html;
  const $ = cheerio.load(html);
  $("script, style, noscript, iframe, nav, footer, header").remove();

  if (PIAOTIA_HOSTS.has(url.hostname)) return chapterFromPiaotia(url, html);
  const headings = $("h1, h2, h3").map((_, element) => clean($(element).text())).get();
  const novelTitle = headings.find((heading) => !/第\s*\d+\s*章/.test(heading)) || "Truyện chưa có tên";
  const title = headings.find((heading) => /第\s*\d+\s*章/.test(heading)) || clean($("title").text()).split("-")[0] || "Chương chưa có tiêu đề";
  const text = extractChapterText($);
  if (text.length < 80) throw new Error("Không tìm được nội dung chương đủ tin cậy từ trang nguồn.");

  const nextHref = $("a")
    .filter((_, element) => clean($(element).text()) === "下一章")
    .last()
    .attr("href");
  const nextChapterUrl = nextHref ? new URL(nextHref, url).toString() : null;
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  if (!externalId) throw new Error("Không xác định được mã chương nguồn.");
  const number = Number(title.match(/第\s*(\d+)\s*章/)?.[1]) || null;

  return {
    novelTitle,
    externalId,
    number,
    title,
    sourceUrl: url.toString(),
    sourceText: text,
    contentHash: createHash("sha256").update(text).digest("hex"),
    nextChapterUrl,
  };
}

function chapterFromPiaotia(url: URL, html: string): CrawledChapter {
  const heading = clean(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const documentTitle = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const match = [heading, documentTitle]
    .map((value) => value.match(/第\s*(\d+)\s*章\s*(.+?)(?:,PT文学\s*$|$)/))
    .find((value): value is RegExpMatchArray => Boolean(value));
  if (!match) throw new Error("Piaotia không trả tiêu đề chương đáng tin cậy.");
  const title = `第${match[1]}章${match[2]?.trim() ? ` ${match[2].trim()}` : ""}`;
  const sourceText = paragraphs(piaotiaBody(html.match(/<\/table>\s*<br\s*\/?>([\s\S]*?)<\/div>\s*<!--/i)?.[1] ?? ""));
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  if (!externalId || sourceText.length < 80) throw new Error("Không tìm được nội dung chương đủ tin cậy từ Piaotia.");
  const nextHref = html.match(/\bnext_page\s*=\s*["']([^"']+)/i)?.[1] ?? null;
  return {
    novelTitle: clean((heading || documentTitle).slice(0, Math.max(0, (heading || documentTitle).indexOf(match[0])))) || "Truyện chưa có tên",
    externalId,
    number: Number(match[1]) || null,
    title,
    sourceUrl: url.toString(),
    sourceText,
    contentHash: createHash("sha256").update(sourceText).digest("hex"),
    nextChapterUrl: nextHref ? new URL(nextHref, url).toString() : null,
  };
}

async function fetchSource(url: URL): Promise<{ kind: "html"; html: string } | { kind: "reader"; markdown: string }> {
  try {
    const response = await fetch(url, {
      headers: {
        "user-agent": "TangThuCac/0.1 (personal reading app; respectful crawler)",
        accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`Nguồn trả về HTTP ${response.status}.`);
    const bytes = await response.arrayBuffer();
    const charset = new TextDecoder("windows-1252").decode(bytes).match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]?.toLowerCase();
    const encoding = charset === "gb2312" || charset === "gbk" ? "gb18030" : charset === "big5" ? "big5" : "utf-8";
    return { kind: "html", html: new TextDecoder(encoding).decode(bytes) };
  } catch (directError) {
    const readerUrl = `https://r.jina.ai/http://${url.hostname}${url.pathname}${url.search}`;
    const response = await fetch(readerUrl, { headers: { accept: "text/plain" }, cache: "no-store" });
    if (!response.ok) throw directError;
    return { kind: "reader", markdown: await response.text() };
  }
}

function chapterFromReader(url: URL, markdown: string): CrawledChapter {
  const titleLine = markdown.match(/^Title:\s*(.+)$/m)?.[1]?.trim() || "Chương chưa có tiêu đề";
  const sourceText = paragraphs(markdown.split(/^Markdown Content:\s*$/m)[1] ?? "");
  if (sourceText.length < 80) throw new Error("Fallback đọc trang nguồn không trả đủ nội dung chương.");
  const title = titleLine.split("-")[0]?.trim() || titleLine;
  const externalId = url.pathname.match(/\/(\d+)\.html$/)?.[1];
  if (!externalId) throw new Error("Không xác định được mã chương nguồn.");

  return {
    novelTitle: titleLine.split("-")[1]?.trim() || "Truyện chưa có tên",
    externalId,
    number: Number(title.match(/第\s*(\d+)\s*章/)?.[1]) || null,
    title,
    sourceUrl: url.toString(),
    sourceText,
    contentHash: createHash("sha256").update(sourceText).digest("hex"),
    // Reader fallback strips navigation. A later manual URL or direct crawl resumes the chain.
    nextChapterUrl: null,
  };
}

export async function crawlFollowingChapters(startUrl: string | null, limit: number) {
  const chapters: CrawledChapter[] = [];
  let nextUrl = startUrl;
  while (nextUrl && chapters.length < limit) {
    const chapter = await crawlChapter(nextUrl);
    chapters.push(chapter);
    nextUrl = chapter.nextChapterUrl;
  }
  return chapters;
}

function extractChapterText($: cheerio.CheerioAPI) {
  const candidates = ["#novelcontent", "#content", "#BookText", ".article-content", ".content", ".nr_nr"];
  for (const selector of candidates) {
    const text = paragraphs($(selector).first().text());
    if (text.length >= 80) return text;
  }

  const h1 = $("h1").first();
  const pieces: string[] = [];
  h1.parent().find("p, br").each((_, element) => {
    const value = clean($(element).text());
    if (value.length > 1 && !/上一章|下一章|返回目錄|章節報錯/.test(value)) pieces.push(value);
  });
  return paragraphs(pieces.join("\n"));
}

function paragraphs(text: string) {
  return text.split(/\n+/).map(clean).filter(Boolean).join("\n\n");
}

function clean(value: string) {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function piaotiaBody(markup: string) {
  const boundary = /(?:[（(]\s*(?:快捷键|快换键)|(?:^|<br\s*\/?>(?:\s|&nbsp;|&#160;)*)上一章(?:\s|<|\|))/i;
  const index = markup.search(boundary);
  const proseMarkup = index >= 0 ? markup.slice(0, index) : markup;
  return clean(proseMarkup.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/gi, " "));
}
