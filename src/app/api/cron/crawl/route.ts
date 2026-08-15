import { serviceDatabase } from "@/lib/access";
import { crawlAndStore } from "@/lib/crawl-store";
import { NextRequest, NextResponse } from "next/server";

// Vercel invokes this daily at 05:00 UTC+7 (configured in vercel.json).
// It only fetches source chapters; this route never calls the AI provider.
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return new NextResponse("Not found", { status: 404 });
  try {
    const database = serviceDatabase();
    const { data: books, error } = await database.from("books").select("id");
    if (error) throw error;
    const results = [];
    for (const book of books ?? []) results.push({ bookId: book.id, ...(await crawlAndStore(database, book.id, { limit: 3 })) });
    return NextResponse.json({ ok: true, results }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể crawl theo lịch." }, { status: 500 });
  }
}
