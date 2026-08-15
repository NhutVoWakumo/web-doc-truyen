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

  const chapters = await crawlFollowingChapters(startUrl, options.limit ?? 3);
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
      translation_status: "queued",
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
  const indexUrl = "https://www.piaotia.com/html/15/15390/";
  const response = await fetch(indexUrl, { headers: { accept: "text/html", "user-agent": "TangThuCac/1.0 personal reader" }, cache: "no-store" });
  if (!response.ok) throw new Error(`Piaotia trả về HTTP ${response.status}.`);
  const bytes = await response.arrayBuffer();
  const html = new TextDecoder("gb18030").decode(bytes);
  const match = html.match(new RegExp(`href=["']([^"']+)["'][^>]*>\\s*第${number}章`));
  if (!match?.[1]) throw new Error(`Không tìm thấy chương ${number} trên Piaotia.`);
  return (await crawlChapter(new URL(match[1], indexUrl).toString())).nextChapterUrl ?? undefined;
}
