import type { SupabaseClient } from "@supabase/supabase-js";
import { crawlChapter, crawlFollowingChapters } from "@/lib/crawler";

type Database = Pick<SupabaseClient, "from">;

export async function crawlAndStore(database: Database, bookId: string, options: { startUrl?: string; limit?: number } = {}) {
  let startUrl = options.startUrl;
  if (!startUrl) {
    const { data: latest, error } = await database
      .from("chapters")
      .select("source_url,chapter_number")
      .eq("book_id", bookId)
      .order("chapter_number", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!latest?.source_url) throw new Error("Truyện chưa có chương để lấy tiếp.");
    startUrl = isLegacyXsw(latest.source_url)
      ? await piaotiaNextChapter(latest.chapter_number)
      : (await crawlChapter(latest.source_url)).nextChapterUrl ?? undefined;
  }
  if (!startUrl) return { count: 0, reachedLatest: true };

  const chapters = new URL(startUrl).hostname.includes("piaotia.com")
    ? await crawlPiaotiaChapters(startUrl, options.limit ?? 3)
    : await crawlFollowingChapters(startUrl, options.limit ?? 3);
  if (!chapters.length) return { count: 0, reachedLatest: true };
  const { error: chapterError } = await database.from("chapters").upsert(
    chapters.map((chapter) => ({
      book_id: bookId,
      external_id: chapter.externalId,
      chapter_number: chapter.number,
      title: chapter.title,
      source_url: chapter.sourceUrl,
      source_text: chapter.sourceText,
      content_hash: chapter.contentHash,
      // Crawling only stores source material. The reader creates the bounded
      // N to N+2 translation window when the user approaches a chapter.
      translation_status: "idle",
    })),
    { onConflict: "book_id,external_id", ignoreDuplicates: true },
  );
  if (chapterError) throw chapterError;

  const { error: bookError } = await database
    .from("books")
    .update({ title: chapters[0].novelTitle, source_domain: new URL(chapters[0].sourceUrl).hostname, updated_at: new Date().toISOString() })
    .eq("id", bookId);
  if (bookError) throw bookError;
  return { count: chapters.length, reachedLatest: chapters.at(-1)?.nextChapterUrl === null };
}

function isLegacyXsw(sourceUrl: string) {
  return ["m.xsw.tw", "www.xsw.tw"].includes(new URL(sourceUrl).hostname);
}

async function piaotiaNextChapter(number: number | null) {
  if (!number) throw new Error("Không xác định được số chương cũ để chuyển sang Piaotia.");
  return piaotiaChapterUrl(number + 1);
}

async function crawlPiaotiaChapters(startUrl: string, limit: number) {
  const chapters = [];
  let url: string | undefined = startUrl;
  while (url && chapters.length < limit) {
    const chapter = await crawlChapter(url);
    chapters.push(chapter);
    url = chapter.nextChapterUrl ?? await piaotiaChapterUrl((chapter.number ?? 0) + 1).catch(() => undefined);
  }
  return chapters;
}

async function piaotiaChapterUrl(number: number) {
  const indexUrl = "https://www.piaotia.com/html/15/15390/";
  let response = await fetch(indexUrl, { headers: { accept: "text/html", "user-agent": "TangThuCac/1.0 personal reader" }, cache: "no-store" });
  let viaReader = false;
  if (!response.ok) { response = await fetch(`https://r.jina.ai/http://www.piaotia.com/html/15/15390/`, { headers: { accept: "text/plain" }, cache: "no-store" }); viaReader = true; }
  if (!response.ok) throw new Error(`Piaotia trả về HTTP ${response.status}.`);
  const bytes = await response.arrayBuffer();
  const html = new TextDecoder(viaReader ? "utf-8" : "gb18030").decode(bytes);
  const href = html.match(new RegExp(`href=["']([^"']+)["'][^>]*>\\s*第${number}章`))?.[1]
    ?? html.match(new RegExp(`\\[第${number}章[^\\]]*\\]\\(([^)]+)\\)`))?.[1];
  if (!href) throw new Error(`Không tìm thấy chương ${number} trên Piaotia.`);
  const chapterUrl = new URL(href, indexUrl);
  chapterUrl.protocol = "https:";
  return chapterUrl.toString();
}
