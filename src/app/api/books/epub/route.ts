import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

type ImportedChapter = { title?: string; text?: string };

const maxChaptersPerRequest = 60;
const maxCharactersPerRequest = 1_500_000;

export async function POST(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const body = await request.json() as { bookId?: string; title?: string; importKey?: string; chapterOffset?: number; chapters?: ImportedChapter[] };
    const bookId = body.bookId?.trim();
    const title = body.title?.trim().slice(0, 300);
    const importKey = body.importKey?.trim();
    const chapters = (body.chapters ?? [])
      .map((chapter) => ({
        title: chapter.title?.trim().slice(0, 500) || "Không có tiêu đề",
        text: chapter.text?.replace(/\u0000/g, "").trim() || "",
      }))
      .filter((chapter) => chapter.text.length > 0);

    if (!bookId) {
      if (!title) return NextResponse.json({ error: "EPUB chưa có tên sách." }, { status: 400 });
      if (!importKey || !/^[a-f0-9]{64}$/i.test(importKey)) return NextResponse.json({ error: "Không xác thực được tệp EPUB." }, { status: 400 });
      const sourceIndexUrl = `epub://sha256/${importKey}`;
      const { data: existing, error: lookupError } = await user.database.from("books").select("id").eq("source_index_url", sourceIndexUrl).maybeSingle();
      if (lookupError) throw lookupError;
      if (existing) return NextResponse.json({ bookId: existing.id, count: 0, resumed: true });
      const { data: book, error } = await user.database.from("books").insert({ owner_id: user.id, title, source_domain: "epub", source_index_url: sourceIndexUrl }).select("id").single();
      if (error || !book) throw error ?? new Error("Không thể tạo sách EPUB.");
      return NextResponse.json({ bookId: book.id, count: 0 });
    }
    if (!chapters.length) return NextResponse.json({ error: "Lô EPUB chưa có chương hợp lệ." }, { status: 400 });
    const totalCharacters = chapters.reduce((total, chapter) => total + chapter.text.length, 0);
    if (chapters.length > maxChaptersPerRequest || totalCharacters > maxCharactersPerRequest) return NextResponse.json({ error: "Lô EPUB quá lớn để nhập an toàn." }, { status: 413 });

    const { data: book, error: bookError } = await user.database.from("books").select("id").eq("id", bookId).single();
    if (bookError || !book) return NextResponse.json({ error: "Không tìm thấy sách EPUB cần nhập." }, { status: 404 });
    const firstNumber = Math.max(0, Math.floor(body.chapterOffset ?? 0)) + 1;

    const { error: chapterError } = await user.database.from("chapters").upsert(chapters.map((chapter, index) => ({
      book_id: book.id,
      external_id: `epub-${firstNumber + index}`,
      chapter_number: firstNumber + index,
      title: chapter.title,
      source_url: `epub://${book.id}/${firstNumber + index}`,
      source_text: chapter.text,
      translation_status: "idle",
    })), { onConflict: "book_id,external_id", ignoreDuplicates: true });
    if (chapterError) throw chapterError;
    return NextResponse.json({ bookId: book.id, count: chapters.length });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể nhập EPUB." }, { status: 400 });
  }
}
