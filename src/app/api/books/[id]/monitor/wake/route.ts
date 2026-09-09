import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

const WAKE_COOLDOWN_MS = 25_000;
const wakes = new Map<string, number>();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { data: book, error } = await user.database.from("books").select("id").eq("id", id).maybeSingle();
    if (error) throw error;
    if (!book) return NextResponse.json({ error: "Không tìm thấy truyện." }, { status: 404 });

    const key = `${user.id}:${id}`;
    const previousWake = wakes.get(key) ?? 0;
    const remainingMs = WAKE_COOLDOWN_MS - (Date.now() - previousWake);
    if (remainingMs > 0) return NextResponse.json({ accepted: false, cooldownSeconds: Math.ceil(remainingMs / 1_000), message: "Worker vừa được đánh thức. Hãy chờ một lát để tránh gửi lệnh trùng." }, { status: 429 });

    const workerUrl = process.env.WORKER_SIGNUP_URL;
    const secret = process.env.CRAWL_BRIDGE_SECRET;
    if (!workerUrl || !secret) return NextResponse.json({ error: "Worker chưa được cấu hình trên server." }, { status: 503 });
    const endpoint = new URL(workerUrl);
    endpoint.pathname = "/run";
    endpoint.search = "";
    const response = await fetch(endpoint, { method: "POST", headers: { "x-crawl-bridge-secret": secret }, cache: "no-store", signal: AbortSignal.timeout(4_000) });
    if (!response.ok) return NextResponse.json({ error: "Worker không phản hồi. Cron 5 phút vẫn sẽ thử lại." }, { status: 502 });
    wakes.set(key, Date.now());
    return NextResponse.json({ accepted: true, message: "Đã đánh thức Worker. Chỉ các job đang tồn tại mới được xử lý; không tạo job hoặc retry mới." }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể đánh thức Worker." }, { status: 400 });
  }
}
