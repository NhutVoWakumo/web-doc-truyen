import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { serviceDatabase } from "@/lib/database";

type SignupBody = { email?: string; password?: string; secretCode?: string };

function matchesSecret(candidate: string, expected: string) {
  const candidateBytes = Buffer.from(candidate);
  const expectedBytes = Buffer.from(expected);
  return candidateBytes.length === expectedBytes.length && timingSafeEqual(candidateBytes, expectedBytes);
}

export async function POST(request: NextRequest) {
  try {
    const { email, password, secretCode } = await request.json() as SignupBody;
    const normalizedEmail = email?.trim().toLowerCase();
    const expectedSecret = process.env.SIGNUP_SECRET;
    const allowedEmail = process.env.ALLOWED_EMAIL?.trim().toLowerCase();

    if (!normalizedEmail || !password || !secretCode) {
      return NextResponse.json({ error: "Điền đủ email, mật khẩu và secret code." }, { status: 400 });
    }
    if (!expectedSecret) {
      return NextResponse.json({ error: "Chưa cấu hình quyền tạo tài khoản." }, { status: 503 });
    }
    if (!matchesSecret(secretCode, expectedSecret)) {
      return NextResponse.json({ error: "Secret code không hợp lệ." }, { status: 403 });
    }
    if (password.length < 10) {
      return NextResponse.json({ error: "Mật khẩu cần ít nhất 10 ký tự." }, { status: 400 });
    }

    const database = serviceDatabase();
    const { data: users, error: listError } = await database.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listError) throw listError;
    const existingUser = users.users.find((user) => user.email?.toLowerCase() === normalizedEmail);
    if (existingUser && normalizedEmail !== allowedEmail) {
      return NextResponse.json({ error: "Email này đã có tài khoản." }, { status: 409 });
    }
    const accountData = { password, email_confirm: true, app_metadata: { reader_access: true } };
    const { error } = existingUser
      ? await database.auth.admin.updateUserById(existingUser.id, accountData)
      : await database.auth.admin.createUser({ email: normalizedEmail, ...accountData });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ ok: true, updated: Boolean(existingUser) });
  } catch {
    return NextResponse.json({ error: "Không thể tạo tài khoản." }, { status: 400 });
  }
}
