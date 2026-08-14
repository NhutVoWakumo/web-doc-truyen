import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const endpoint = process.env.WORKER_SIGNUP_URL;
    if (!endpoint) return NextResponse.json({ error: "Chưa cấu hình dịch vụ tạo tài khoản." }, { status: 503 });
    const body = await request.text();
    const upstream = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body, cache: "no-store", signal: AbortSignal.timeout(15_000) });
    const payload = await upstream.text();
    return new NextResponse(payload, { status: upstream.status, headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Không thể kết nối dịch vụ tạo tài khoản." }, { status: 503 });
  }
}
