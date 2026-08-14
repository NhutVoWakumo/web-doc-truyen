import { requireCronSecret } from "@/lib/access";
import { crawlBookForward } from "@/lib/book-crawl";
import { serviceDatabase } from "@/lib/database";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    requireCronSecret(request);
    const db = serviceDatabase();
    const { data: books, error } = await db.from("books").select("id");
    if (error) throw error;

    let added = 0;
    for (const book of books ?? []) added += await crawlBookForward(db, book.id, 3);
    return NextResponse.json({ added });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể chạy lịch crawl." }, { status: 401 });
  }
}
