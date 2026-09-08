import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    await requireAllowedUser(request);
    // requireAllowedUser above protects this endpoint. Provider model IDs are
    // safe to return, while the cache itself remains Worker/server-owned.
    const { data, error } = await serviceDatabase().from("provider_models").select("id").order("id");
    if (error) throw error;
    return NextResponse.json({ models: (data ?? []).map((model) => model.id) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lấy models." }, { status: 400 });
  }
}
