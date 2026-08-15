import { requireAllowedUser } from "@/lib/access";
import { crawlAndStore } from "@/lib/crawl-store";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const body = await request.json() as { chapterUrl?: string };
    if (!body.chapterUrl) return NextResponse.json({ error: "Thiếu URL chương." }, { status: 400 });
    const chapterUrl = new URL(body.chapterUrl);
    const isXsw = ["m.xsw.tw", "www.xsw.tw"].includes(chapterUrl.hostname) && /^\/\d+\/\d+\.html$/.test(chapterUrl.pathname);
    const isPiaotia = ["www.piaotia.com", "piaotia.com"].includes(chapterUrl.hostname) && /^\/html\/\d+\/\d+\/\d+\.html$/.test(chapterUrl.pathname);
    if (chapterUrl.protocol !== "https:" || (!isXsw && !isPiaotia)) {
      return NextResponse.json({ error: "Chỉ nhận URL chương HTTPS từ m.xsw.tw hoặc Piaotia." }, { status: 400 });
    }
    const { data: book, error: bookError } = await user.database.from("books").insert({
      owner_id: user.id,
      title: "Đang lấy thông tin truyện…",
      source_domain: chapterUrl.hostname,
      source_index_url: new URL(".", chapterUrl).toString(),
      last_read_external_id: chapterUrl.pathname.match(/\/(\d+)\.html$/)?.[1] ?? "",
    }).select("id").single();
    if (bookError) throw bookError;
    const result = await crawlAndStore(user.database, book.id, { startUrl: chapterUrl.toString(), limit: 3 });
    return NextResponse.json({ bookId: book.id, queued: false, message: `Đã lấy ${result.count} chương nguồn từ mốc này.` });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể thêm truyện." }, { status: 400 });
  }
}
