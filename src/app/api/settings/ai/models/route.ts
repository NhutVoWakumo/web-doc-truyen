import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { data, error } = await user.database.from("provider_models").select("id").order("id");
    if (error) throw error;
    return NextResponse.json({ models: (data ?? []).map((model) => model.id) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lấy models." }, { status: 400 });
  }
}
