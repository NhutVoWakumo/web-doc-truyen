import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";

export type AppUser = { id: string; email?: string; database: SupabaseClient };

function publicCredentials() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase chưa được cấu hình.");
  return { url, key };
}

export function databaseForToken(token: string) {
  const { url, key } = publicCredentials();
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

export function serviceDatabase() {
  const { url } = publicCredentials();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Supabase service role chưa được cấu hình.");
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function requireAllowedUser(request: NextRequest): Promise<AppUser> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("Bạn cần đăng nhập để thực hiện thao tác này.");
  const database = databaseForToken(token);
  const { data, error } = await database.auth.getUser(token);
  if (error || !data.user) throw new Error("Phiên đăng nhập không hợp lệ.");

  const { data: membership, error: membershipError } = await database
    .from("app_users")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (membershipError) throw membershipError;
  if (!membership) throw new Error("Tài khoản này chưa được cấp quyền sử dụng ứng dụng.");
  return { id: data.user.id, email: data.user.email, database };
}
