import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const body = await request.json() as { chapterUrl?: string };
    if (!body.chapterUrl) return NextResponse.json({ error: "Thiếu URL chương." }, { status: 400 });
    const chapterUrl = new URL(body.chapterUrl);
    if (chapterUrl.protocol !== "https:" || !["m.xsw.tw", "www.xsw.tw"].includes(chapterUrl.hostname) || !/^\/\d+\/\d+\.html$/.test(chapterUrl.pathname)) {
      return NextResponse.json({ error: "Chỉ nhận URL chương HTTPS từ m.xsw.tw." }, { status: 400 });
    }
    const { data: book, error: bookError } = await user.database.from("books").insert({
      owner_id: user.id,
      title: "Đang lấy thông tin truyện…",
      source_domain: chapterUrl.hostname,
      source_index_url: new URL(".", chapterUrl).toString(),
      last_read_external_id: chapterUrl.pathname.match(/\/(\d+)\.html$/)?.[1] ?? "",
    }).select("id").single();
    if (bookError) throw bookError;
    const { error: jobError } = await user.database.from("crawl_jobs").insert({ book_id: book.id, requested_by: user.id, source: "manual", kind: "import", start_url: chapterUrl.toString(), max_chapters: 3 });
    if (jobError) throw jobError;
    return NextResponse.json({ bookId: book.id, queued: true, message: "Đã xếp hàng lấy chương. Worker sẽ xử lý trong tối đa 5 phút." });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể thêm truyện." }, { status: 400 });
  }
}
