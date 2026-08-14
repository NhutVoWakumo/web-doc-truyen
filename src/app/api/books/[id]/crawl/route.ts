import { requireAllowedUser } from "@/lib/access";
import { crawlBookForward } from "@/lib/book-crawl";
import { serviceDatabase } from "@/lib/database";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const db = serviceDatabase();
    const { data: book, error } = await db.from("books").select("id").eq("id", id).eq("owner_id", user.id).single();
    if (error || !book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    const added = await crawlBookForward(db, id);
    return NextResponse.json({ added });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể crawl truyện." }, { status: 400 });
  }
}
