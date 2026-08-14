import * as cheerio from "cheerio";
import { createHash } from "node:crypto";

const ALLOWED_HOSTS = new Set(["m.xsw.tw", "www.xsw.tw"]);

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
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new Error("Nguồn chưa được hỗ trợ. Hiện chỉ nhận URL m.xsw.tw qua HTTPS.");
  }
  if (!/^\/\d+\/\d+\.html$/.test(url.pathname)) {
    throw new Error("URL phải là một trang chương truyện hợp lệ.");
  }
  return url;
}

export async function crawlChapter(rawUrl: string): Promise<CrawledChapter> {
  const url = assertSupportedSource(rawUrl);
  const response = await fetch(url, {
    headers: {
      "user-agent": "TangThuCac/0.1 (personal reading app; respectful crawler)",
      accept: "text/html,application/xhtml+xml",
    },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Nguồn trả về HTTP ${response.status}.`);

  const html = await response.text();
  const $ = cheerio.load(html);
  $("script, style, noscript, iframe, nav, footer, header").remove();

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
