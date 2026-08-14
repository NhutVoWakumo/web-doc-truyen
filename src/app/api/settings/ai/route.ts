import { requireAllowedUser } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { data, error } = await user.database.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    const { count, error: modelsError } = await user.database.from("provider_models").select("id", { count: "exact", head: true });
    if (modelsError) throw modelsError;
    return NextResponse.json({ configured: Boolean(count), model: data?.ai_model ?? null });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể tải Settings." }, { status: 401 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { model } = await request.json() as { model?: string };
    if (!model) return NextResponse.json({ error: "Hãy chọn model." }, { status: 400 });
    const { data: available } = await user.database.from("provider_models").select("id").eq("id", model).maybeSingle();
    if (!available) return NextResponse.json({ error: "Model không có trong danh sách Worker đã đồng bộ. Hãy chờ lần chạy kế tiếp." }, { status: 400 });
    const { error } = await user.database.from("app_settings").upsert({ owner_id: user.id, ai_model: model, updated_at: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ model });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lưu Settings." }, { status: 400 });
  }
}
