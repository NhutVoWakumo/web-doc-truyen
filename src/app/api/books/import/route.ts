import { requireAllowedUser } from "@/lib/access";
import { crawlChapter } from "@/lib/crawler";
import { serviceDatabase } from "@/lib/database";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const body = await request.json() as { chapterUrl?: string };
    if (!body.chapterUrl) return NextResponse.json({ error: "Thiếu URL chương." }, { status: 400 });

    const chapter = await crawlChapter(body.chapterUrl);
    const db = serviceDatabase();
    const sourceDomain = new URL(chapter.sourceUrl).hostname;
    const { data: book, error: bookError } = await db.from("books").insert({
      owner_id: user.id,
      title: "Hồng Mông Bá Thể Quyết",
      source_domain: sourceDomain,
      source_index_url: new URL(".", chapter.sourceUrl).toString(),
      last_read_external_id: chapter.externalId,
      last_read_number: chapter.number,
    }).select("id").single();
    if (bookError) throw bookError;

    const { error: chapterError } = await db.from("chapters").insert({
      book_id: book.id,
      external_id: chapter.externalId,
      chapter_number: chapter.number,
      title: chapter.title,
      source_url: chapter.sourceUrl,
      source_text: chapter.sourceText,
      content_hash: chapter.contentHash,
      translation_status: "ready",
    });
    if (chapterError) throw chapterError;

    return NextResponse.json({ bookId: book.id, chapter });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể thêm truyện." }, { status: 400 });
  }
}
