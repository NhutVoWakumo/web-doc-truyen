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
    if (!expectedSecret || !allowedEmail) {
      return NextResponse.json({ error: "Chưa cấu hình quyền tạo tài khoản." }, { status: 503 });
    }
    if (!matchesSecret(secretCode, expectedSecret)) {
      return NextResponse.json({ error: "Secret code không hợp lệ." }, { status: 403 });
    }
    if (normalizedEmail !== allowedEmail) {
      return NextResponse.json({ error: "Email này không được phép tạo tài khoản." }, { status: 403 });
    }
    if (password.length < 10) {
      return NextResponse.json({ error: "Mật khẩu cần ít nhất 10 ký tự." }, { status: 400 });
    }

    const { error } = await serviceDatabase().auth.admin.createUser({
      email: normalizedEmail,
      password,
      email_confirm: true,
    });
    if (error) {
      const status = /already been registered/i.test(error.message) ? 409 : 400;
      return NextResponse.json({ error: status === 409 ? "Email này đã có tài khoản." : error.message }, { status });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Không thể tạo tài khoản." }, { status: 400 });
  }
}
