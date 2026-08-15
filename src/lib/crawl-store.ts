import type { SupabaseClient } from "@supabase/supabase-js";
import { crawlChapter, crawlFollowingChapters } from "@/lib/crawler";

type Database = Pick<SupabaseClient, "from">;

export async function crawlAndStore(database: Database, bookId: string, options: { startUrl?: string; limit?: number } = {}) {
  let startUrl = options.startUrl;
  if (!startUrl) {
    const { data: latest, error } = await database
      .from("chapters")
      .select("source_url")
      .eq("book_id", bookId)
      .order("chapter_number", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!latest?.source_url) throw new Error("Truyện chưa có chương để lấy tiếp.");
    startUrl = (await crawlChapter(latest.source_url)).nextChapterUrl ?? undefined;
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
