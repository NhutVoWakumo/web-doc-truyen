import { requireAllowedUser } from "@/lib/access";
import { getAIConfiguration, listAvailableModels } from "@/lib/ai-settings";
import { serviceDatabase } from "@/lib/database";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const db = serviceDatabase();
    const { data, error } = await db.from("app_settings").select("ai_model").eq("owner_id", user.id).maybeSingle();
    if (error) throw error;
    const { configured } = getAIConfiguration();
    return NextResponse.json({ configured, model: data?.ai_model ?? null });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể tải Settings." }, { status: 401 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await requireAllowedUser(request);
    const { model } = await request.json() as { model?: string };
    if (!model) return NextResponse.json({ error: "Hãy chọn model." }, { status: 400 });
    if (!(await listAvailableModels()).includes(model)) return NextResponse.json({ error: "Model không hợp lệ với provider hiện tại." }, { status: 400 });
    const { error } = await serviceDatabase().from("app_settings").upsert({ owner_id: user.id, ai_model: model, updated_at: new Date().toISOString() });
    if (error) throw error;
    return NextResponse.json({ model });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không thể lưu Settings." }, { status: 400 });
  }
}
