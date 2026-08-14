import { crawlChapter, crawlFollowingChapters, type CrawledChapter } from "@/lib/crawler";
import { serviceDatabase } from "@/lib/database";

type Database = ReturnType<typeof serviceDatabase>;

function chapterRow(bookId: string, chapter: CrawledChapter) {
  return {
    book_id: bookId,
    external_id: chapter.externalId,
    chapter_number: chapter.number,
    title: chapter.title,
    source_url: chapter.sourceUrl,
    source_text: chapter.sourceText,
    content_hash: chapter.contentHash,
    translation_status: "queued",
  };
}

export async function importBookFromAnchor(db: Database, ownerId: string, chapterUrl: string) {
  const anchor = await crawlChapter(chapterUrl);
  const chapters = [anchor, ...(await crawlFollowingChapters(anchor.nextChapterUrl, 4))];
  const { data: book, error: bookError } = await db.from("books").insert({
    owner_id: ownerId,
    title: anchor.novelTitle,
    source_domain: new URL(anchor.sourceUrl).hostname,
    source_index_url: new URL(".", anchor.sourceUrl).toString(),
    last_read_external_id: anchor.externalId,
    last_read_number: anchor.number,
  }).select("id").single();
  if (bookError) throw bookError;
  const { error: chaptersError } = await db.from("chapters").insert(chapters.map((chapter) => chapterRow(book.id, chapter)));
  if (chaptersError) throw chaptersError;
  return { book, imported: chapters.length };
}

export async function crawlBookForward(db: Database, bookId: string, limit = 5) {
  const { data: latest, error: latestError } = await db.from("chapters").select("source_url").eq("book_id", bookId).order("chapter_number", { ascending: false, nullsFirst: false }).limit(1).single();
  if (latestError) throw latestError;
  const latestChapter = await crawlChapter(latest.source_url);
  const chapters = await crawlFollowingChapters(latestChapter.nextChapterUrl, limit);
  if (!chapters.length) return 0;
  const { error } = await db.from("chapters").upsert(chapters.map((chapter) => chapterRow(bookId, chapter)), { onConflict: "book_id,external_id", ignoreDuplicates: true });
  if (error) throw error;
  return chapters.length;
}
