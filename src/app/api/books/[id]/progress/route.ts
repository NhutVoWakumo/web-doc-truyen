import { requireAllowedUser, serviceDatabase } from "@/lib/access";
import { NextRequest, NextResponse } from "next/server";

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAllowedUser(request);
    const { id } = await context.params;
    const { externalId, chapterNumber } = await request.json() as { externalId?: string; chapterNumber?: number | null };
    if (!externalId || !Number.isInteger(chapterNumber) || !chapterNumber || chapterNumber < 1) return NextResponse.json({ error: "Thiếu chương đang đọc." }, { status: 400 });
    const database = serviceDatabase();
    // Requests from chapters A then B can arrive out of order on a mobile
    // network. Never let late request A overwrite the newer resume point B.
    const { error } = await database.from("books")
      .update({ last_read_external_id: externalId, last_read_number: chapterNumber, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("owner_id", user.id)
      .or(`last_read_number.is.null,last_read_number.lte.${chapterNumber}`);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Không lưu được tiến độ." }, { status: 400 });
  }
}
