import { requireAllowedUser } from "@/lib/access";
import { listAvailableModels } from "@/lib/ai-settings";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    await requireAllowedUser(request);
    return NextResponse.json({ models: await listAvailableModels() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lấy models." }, { status: 400 });
  }
}
