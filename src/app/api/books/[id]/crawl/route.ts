import { requireAllowedUser } from "@/lib/access";
import { crawlAndStore } from "@/lib/crawl-store";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: book, error } = await user.database.from("books").select("id").eq("id", id).single();
    if (error || !book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    const result = await crawlAndStore(user.database, id, { limit: 3 });
    return NextResponse.json({ queued: false, message: result.count ? `Đã lấy thêm ${result.count} chương nguồn.` : "Đã ở chương mới nhất." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể crawl truyện." }, { status: 400 });
  }
}
