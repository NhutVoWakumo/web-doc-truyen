import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";

type AppUser = { id: string; email?: string };

function publicSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase chưa được cấu hình.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireAllowedUser(request: NextRequest): Promise<AppUser> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Bạn cần đăng nhập để thực hiện thao tác này.");
  const { data, error } = await publicSupabase().auth.getUser(token);
  if (error || !data.user) throw new Error("Phiên đăng nhập không hợp lệ.");

  const allowedId = process.env.ALLOWED_USER_ID;
  const allowedEmail = process.env.ALLOWED_EMAIL?.toLowerCase();
  const allowed = data.user.app_metadata.reader_access === true || (allowedId && data.user.id === allowedId) || (allowedEmail && data.user.email?.toLowerCase() === allowedEmail);
  if (!allowed) throw new Error("Tài khoản này không có quyền sử dụng ứng dụng.");
  return { id: data.user.id, email: data.user.email };
}

export function requireCronSecret(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const token = request.headers.get("authorization");
  if (!secret || token !== `Bearer ${secret}`) throw new Error("Cron không được xác thực.");
}
