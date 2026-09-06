import { NextRequest, NextResponse } from "next/server";

// This is a relay, not a public work endpoint. A Worker checkpoint calls it
// with the shared bridge secret; Vercel then wakes the Worker in a separate
// request chain. Cloudflare does not reliably permit Worker-to-self chains.
export async function POST(request: NextRequest) {
  const secret = process.env.CRAWL_BRIDGE_SECRET;
  const workerUrl = process.env.WORKER_SIGNUP_URL;
  if (!secret || !workerUrl || request.headers.get("x-crawl-bridge-secret") !== secret) return new NextResponse("Not found", { status: 404 });
  const endpoint = new URL(workerUrl);
  endpoint.pathname = "/run";
  endpoint.search = "";
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "x-crawl-bridge-secret": secret },
      cache: "no-store",
      signal: AbortSignal.timeout(4_000),
    });
    if (!response.ok) return NextResponse.json({ error: "Không thể đánh thức Worker." }, { status: 502 });
    return NextResponse.json({ accepted: true }, { status: 202, headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Không thể đánh thức Worker." }, { status: 502 });
  }
}
