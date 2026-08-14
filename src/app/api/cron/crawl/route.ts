import { NextResponse } from "next/server";

// Scheduling is isolated in Cloudflare Worker. A known Vercel URL cannot run jobs.
export async function GET() {
  return new NextResponse("Not found", { status: 404 });
}
