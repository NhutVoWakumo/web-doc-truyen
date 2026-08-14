import { requireAllowedUser } from "@/lib/access";
import { importBookFromAnchor } from "@/lib/book-crawl";
import { serviceDatabase } from "@/lib/database";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const body = await request.json() as { chapterUrl?: string };
    if (!body.chapterUrl) return NextResponse.json({ error: "Thiếu URL chương." }, { status: 400 });

    const db = serviceDatabase();
    const imported = await importBookFromAnchor(db, user.id, body.chapterUrl);
    return NextResponse.json({ bookId: imported.book.id, imported: imported.imported });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể thêm truyện." }, { status: 400 });
  }
}
