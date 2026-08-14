"use client";

import { CheckCircle, CaretLeft, CircleNotch, GoogleLogo, Key, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

type SettingsResponse = { configured: boolean; baseUrl: string | null; model: string | null; error?: string };

export function AISettingsPanel() {
  const supabase = useMemo<SupabaseClient | null>(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && key ? createClient(url, key) : null;
  }, []);
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((_, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  async function loadAISettings(token: string) {
    setLoading(true);
    setNotice(null);
    try {
      const headers = { authorization: `Bearer ${token}` };
      const configResponse = await fetch("/api/settings/ai", { headers });
      const config = await configResponse.json() as SettingsResponse;
      if (!configResponse.ok) throw new Error(config.error ?? "Không thể tải AI Settings.");
      setSettings(config);
      setModel(config.model ?? "");
      if (!config.configured) return;
      const modelsResponse = await fetch("/api/settings/ai/models", { headers });
      const payload = await modelsResponse.json() as { models?: string[]; error?: string };
      if (!modelsResponse.ok) throw new Error(payload.error ?? "Không thể lấy danh sách model.");
      setModels(payload.models ?? []);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Đã xảy ra lỗi.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => void loadAISettings(session.access_token), 0);
    return () => window.clearTimeout(timer);
  }, [session]);

  async function sendMagicLink() {
    if (!supabase || !email) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: `${window.location.origin}/settings` } });
    setNotice(error ? error.message : "Đã gửi magic link. Mở email rồi quay lại trang này.");
    setLoading(false);
  }

  async function signInWithGoogle() {
    if (!supabase) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/settings` } });
    if (error) {
      setNotice(error.message);
      setLoading(false);
    }
  }

  async function saveModel() {
    if (!session || !model) return;
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch("/api/settings/ai", {
        method: "PUT",
        headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ model }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Không thể lưu model.");
      setNotice("Đã lưu model. Các chương mới sẽ dùng lựa chọn này.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Đã xảy ra lỗi.");
    } finally {
      setLoading(false);
    }
  }

  if (!supabase) return <ConfigHint />;
  if (!session) {
    return <main className="min-h-[100dvh] bg-[var(--paper)] px-5 py-8 md:px-10 md:py-12"><div className="mx-auto max-w-2xl"><Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] transition hover:text-[var(--jade)]"><CaretLeft size={18} /> Về không gian đọc</Link><section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><Key size={20} /></span><div><h2 className="font-semibold">Đăng nhập để mở Settings</h2><p className="mt-1 text-sm text-[var(--muted)]">Chỉ Google account được allow-list mới có thể lưu model.</p></div></div><button onClick={signInWithGoogle} disabled={loading} className="mt-7 inline-flex items-center gap-2 rounded-xl border border-[var(--line)] bg-white px-4 py-2.5 text-sm font-semibold text-[var(--ink)] shadow-sm transition hover:bg-[var(--paper)] disabled:opacity-50"><GoogleLogo size={18} weight="bold" /> {loading ? "Đang chuyển đến Google..." : "Tiếp tục với Google"}</button>{notice && <p className="mt-5 text-sm text-[var(--jade)]">{notice}</p>}</section></div></main>;
  }

  return (
    <main className="min-h-[100dvh] bg-[var(--paper)] px-5 py-8 md:px-10 md:py-12">
      <div className="mx-auto max-w-2xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] transition hover:text-[var(--jade)]"><CaretLeft size={18} /> Về không gian đọc</Link>
        <header className="mt-12"><p className="text-sm font-semibold text-[var(--jade)]">CÀI ĐẶT CÁ NHÂN</p><h1 className="mt-3 text-4xl font-semibold tracking-tight">AI dịch truyện</h1><p className="mt-4 max-w-xl text-[15px] leading-7 text-[var(--muted)]">Key chỉ nằm trong Environment Variables của Vercel. Trang này không hiển thị, nhận hoặc lưu API key.</p></header>

        {!supabase ? <ConfigHint /> : !session ? (
          <section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><Key size={20} /></span><div><h2 className="font-semibold">Đăng nhập để mở Settings</h2><p className="mt-1 text-sm text-[var(--muted)]">Chỉ email được allow-list trên Vercel mới có thể lưu model.</p></div></div><label className="mt-7 block text-sm font-medium">Email của bạn</label><input value={email} onChange={(event) => setEmail(event.target.value)} type="email" className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)] focus:ring-2 focus:ring-[var(--jade-soft)]" placeholder="you@example.com" /><button onClick={sendMagicLink} disabled={!email || loading} className="mt-4 rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Gửi magic link</button></section>
        ) : (
          <section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 md:p-8"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><Sparkle size={20} weight="fill" /></span><div><h2 className="font-semibold">Provider trên server</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">{settings?.configured ? `Sẵn sàng tại ${settings.baseUrl}` : "Chưa có AI_API_KEY hoặc AI_BASE_URL trên Vercel."}</p></div></div>{settings?.configured && <><label className="mt-8 block text-sm font-medium">Model</label><select value={model} onChange={(event) => setModel(event.target.value)} disabled={loading} className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)] focus:ring-2 focus:ring-[var(--jade-soft)]"><option value="">Chọn model từ provider</option>{models.map((item) => <option value={item} key={item}>{item}</option>)}</select><p className="mt-2 text-xs leading-5 text-[var(--muted)]">Danh sách này được server lấy trực tiếp từ endpoint <code>/models</code> của provider.</p><button onClick={saveModel} disabled={!model || loading} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{loading && <CircleNotch className="animate-spin" size={16} />} Lưu model</button></>}{notice && <p className="mt-6 flex items-start gap-2 rounded-xl bg-[var(--jade-soft)] px-4 py-3 text-sm leading-6 text-[var(--jade)]">{notice.includes("lỗi") ? <WarningCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle size={19} className="mt-0.5 shrink-0" weight="fill" />}{notice}</p>}</section>
        )}
      </div>
    </main>
  );
}

function ConfigHint() {
  return <section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6"><h2 className="font-semibold">Thiếu cấu hình Supabase public</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Thêm NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY trên Vercel rồi deploy lại.</p></section>;
}
