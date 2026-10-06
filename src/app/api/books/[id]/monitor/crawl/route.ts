import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

const MAX_CHAPTERS_PER_BATCH = 3;
const CRAWLABLE_HOSTS = new Set(["m.xsw.tw", "www.xsw.tw", "piaotia.com", "www.piaotia.com", "www.85novel.com"]);

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: book, error: bookError } = await user.database.from("books").select("id").eq("id", id).maybeSingle();
    if (bookError) throw bookError;
    if (!book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });

    const { data: latest, error: latestError } = await user.database
      .from("chapters")
      .select("source_url")
      .eq("book_id", id)
      .order("chapter_number", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle();
    if (latestError) throw latestError;
    if (!latest?.source_url || !isSupportedChapterUrl(latest.source_url)) {
      return NextResponse.json({ error: "Bộ này chưa có nguồn web được hỗ trợ để crawl." }, { status: 409 });
    }

    const { data: active, error: activeError } = await user.database
      .from("crawl_jobs")
      .select("id,status")
      .eq("book_id", id)
      .in("status", ["queued", "running"])
      .limit(1)
      .maybeSingle();
    if (activeError) throw activeError;
    if (active) {
      return NextResponse.json({ accepted: false, active: true, message: "Đã có một lượt crawl của bộ này đang chờ hoặc đang chạy." }, { status: 202 });
    }

    const { data: job, error: insertError } = await user.database
      .from("crawl_jobs")
      .insert({ book_id: id, requested_by: user.id, status: "queued", source: "manual", kind: "backfill", max_chapters: MAX_CHAPTERS_PER_BATCH })
      .select("id")
      .single();
    if (insertError) {
      // The partial unique index is the final guard against simultaneous taps
      // or another serverless instance creating the same active crawl.
      if (insertError.code === "23505") {
        return NextResponse.json({ accepted: false, active: true, message: "Lượt crawl đã được xếp bởi một yêu cầu khác." }, { status: 202 });
      }
      throw insertError;
    }

    const woke = await wakeCrawler();
    return NextResponse.json({
      accepted: true,
      jobId: job.id,
      message: woke
        ? "Đã xếp lượt crawl và đánh thức Worker. Chỉ lấy chương nguồn, không gọi AI."
        : "Đã xếp lượt crawl. Worker chưa nhận lệnh đánh thức; cron sẽ thử nhận job ở lượt kế tiếp.",
    }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể xếp lượt crawl." }, { status: 400 });
  }
}

function isSupportedChapterUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !CRAWLABLE_HOSTS.has(url.hostname)) return false;
    if (url.hostname.includes("xsw")) return /^\/\d+\/\d+\.html$/.test(url.pathname);
    if (url.hostname === "www.85novel.com") return /^\/book\/2500946\/\d+\.html$/.test(url.pathname);
    return /^\/html\/\d+\/\d+\/\d+\.html$/.test(url.pathname);
  } catch {
    return false;
  }
}

async function wakeCrawler() {
  const workerUrl = process.env.WORKER_SIGNUP_URL;
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  if (!workerUrl || !secret) return false;
  const endpoint = new URL(workerUrl);
  endpoint.pathname = "/run-crawl";
  endpoint.search = "";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "x-crawl-bridge-secret": secret },
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
