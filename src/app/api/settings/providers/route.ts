import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const workerUrl = process.env.WORKER_SIGNUP_URL;
    const secret = process.env.CRAWL_BRIDGE_SECRET;
    if (!workerUrl || !secret) throw new Error("Worker chưa được cấu hình.");
    const endpoint = new URL(workerUrl);
    endpoint.pathname = "/provider-vault";
    endpoint.search = "";
    const body = await request.json();
    const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json", "x-crawl-bridge-secret": secret }, body: JSON.stringify({ ...body, ownerId: user.id }), cache: "no-store", signal: AbortSignal.timeout(15_000) });
    return new NextResponse(await response.text(), { status: response.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể cấu hình provider." }, { status: 400 });
  }
}
