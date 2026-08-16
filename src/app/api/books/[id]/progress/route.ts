import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { externalId, chapterNumber } = await request.json() as { externalId?: string; chapterNumber?: number | null };
    if (!externalId) return NextResponse.json({ error: "Thiếu chương đang đọc." }, { status: 400 });
    const database = serviceDatabase();
    const { error } = await database.from("books").update({ last_read_external_id: externalId, last_read_number: chapterNumber, updated_at: new Date().toISOString() }).eq("id", id).eq("owner_id", user.id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không lưu được tiến độ." }, { status: 400 });
  }
}
