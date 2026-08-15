import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: book, error } = await user.database.from("books").select("id").eq("id", id).single();
    if (error || !book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });
    const { error: jobError } = await user.database.from("crawl_jobs").insert({ book_id: id, requested_by: user.id, source: "manual", kind: "backfill", max_chapters: 3 });
    if (jobError?.code === "23505") return NextResponse.json({ queued: false, message: "Đã có job crawl đang chờ hoặc chạy." });
    if (jobError) throw jobError;
    return NextResponse.json({ queued: true, message: "Đã xếp hàng tiếp tục tải truyện về thư khố." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể crawl truyện." }, { status: 400 });
  }
}
