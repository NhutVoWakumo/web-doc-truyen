"use client";

import { BatteryLow, CheckCircle, CaretLeft, CircleNotch, DownloadSimple, Key, Minus, Plus, Sparkle, TextAa, WarningCircle } from "@phosphor-icons/react";
import { type Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { readLastReaderPath, subscribeLastReaderPath } from "@/lib/reader-cache";
import { readerFontOptions, readerFontStack, readerPreferencesServerSnapshot, readerPreferencesSnapshot, subscribeReaderPreferences, writeReaderPreferences, type ReaderPreferences } from "@/lib/reader-preferences";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import type { DeferredInstallPrompt } from "@/components/pwa-registration";

type SettingsResponse = { configured: boolean; model: string | null; error?: string };

export function AISettingsPanel() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const [loading, setLoading] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<DeferredInstallPrompt | null>(() => typeof window === "undefined" ? null : window.__xianInstallPrompt ?? null);
  const [installed, setInstalled] = useState(() => typeof window !== "undefined" && (window.matchMedia("(display-mode: standalone)").matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)));
  const readerHref = useSyncExternalStore(subscribeLastReaderPath, readLastReaderPath, () => "/");
  const readerPreferences = useSyncExternalStore(subscribeReaderPreferences, readerPreferencesSnapshot, readerPreferencesServerSnapshot);

  function updateReaderPreferences(next: ReaderPreferences) {
    writeReaderPreferences(next);
  }

  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) return setSession(null);
      const { data: user, error } = await supabase.auth.getUser(data.session.access_token);
      if (error || !user.user) {
        await supabase.auth.signOut();
        return setSession(null);
      }
      setSession(data.session);
    })();
    const { data: listener } = supabase.auth.onAuthStateChange((_, nextSession) => setSession(nextSession));
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    const update = () => setInstallPrompt(window.__xianInstallPrompt ?? null);
    const installedApp = () => {
      setInstalled(true);
      setInstallPrompt(null);
    };
    window.addEventListener("xian-installable", update);
    window.addEventListener("xian-installed", installedApp);
    return () => {
      window.removeEventListener("xian-installable", update);
      window.removeEventListener("xian-installed", installedApp);
    };
  }, []);

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === "accepted") setInstalled(true);
    setInstallPrompt(null);
  }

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
    return <main className="min-h-[100dvh] bg-[var(--paper)] px-5 py-8 md:px-10 md:py-12"><div className="mx-auto max-w-2xl"><Link href={readerHref} className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] transition hover:text-[var(--jade)]"><CaretLeft size={18} /> Về không gian đọc</Link><section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6"><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><Key size={20} /></span><div><h2 className="font-semibold">Đăng nhập để mở Settings</h2><p className="mt-1 text-sm text-[var(--muted)]">Đăng nhập ở trang đọc bằng email và mật khẩu, rồi quay lại đây.</p></div></div><Link href={readerHref} className="mt-7 inline-flex rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white">Về trang đăng nhập</Link></section></div></main>;
  }

  return (
    <main className="min-h-[100dvh] bg-[var(--paper)] px-5 py-8 md:px-10 md:py-12">
      <div className="mx-auto max-w-2xl">
        <Link href={readerHref} className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] transition hover:text-[var(--jade)]"><CaretLeft size={18} /> Về không gian đọc</Link>
        <header className="mt-12"><p className="text-sm font-semibold text-[var(--jade)]">CÀI ĐẶT CÁ NHÂN</p><h1 className="mt-3 text-4xl font-semibold tracking-tight">Không gian đọc</h1><p className="mt-4 max-w-xl text-[15px] leading-7 text-[var(--muted)]">Tùy chỉnh cách hiển thị truyện trên thiết bị này và chọn model dịch từ provider.</p></header>

        <section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 md:p-8">
          <div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><TextAa size={21} weight="bold" /></span><div><h2 className="font-semibold">Chữ trong trang đọc</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">Lựa chọn được lưu riêng trên thiết bị này.</p></div></div>
          <div className="mt-8 flex items-center justify-between"><label htmlFor="reader-font-size" className="text-sm font-medium">Cỡ chữ</label><output htmlFor="reader-font-size" className="text-sm font-semibold text-[var(--jade)]">{readerPreferences.fontSize}px</output></div>
          <div className="mt-4 grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-3"><button type="button" aria-label="Giảm cỡ chữ" disabled={readerPreferences.fontSize <= 16} onClick={() => updateReaderPreferences({ ...readerPreferences, fontSize: readerPreferences.fontSize - 1 })} className="grid size-11 place-items-center rounded-xl border border-[var(--line)] text-[var(--muted)] transition hover:border-[var(--jade)] hover:text-[var(--jade)] active:scale-[.97] disabled:opacity-35"><Minus size={17} weight="bold" /></button><input id="reader-font-size" type="range" min="16" max="28" step="1" value={readerPreferences.fontSize} onChange={(event) => updateReaderPreferences({ ...readerPreferences, fontSize: Number(event.target.value) })} className="w-full accent-[var(--jade)]" /><button type="button" aria-label="Tăng cỡ chữ" disabled={readerPreferences.fontSize >= 28} onClick={() => updateReaderPreferences({ ...readerPreferences, fontSize: readerPreferences.fontSize + 1 })} className="grid size-11 place-items-center rounded-xl border border-[var(--line)] text-[var(--muted)] transition hover:border-[var(--jade)] hover:text-[var(--jade)] active:scale-[.97] disabled:opacity-35"><Plus size={17} weight="bold" /></button></div>
          <div className="mt-8"><p className="text-sm font-medium">Kiểu chữ</p><div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">{readerFontOptions.map((option) => <button key={option.id} type="button" onClick={() => updateReaderPreferences({ ...readerPreferences, font: option.id })} className={`rounded-xl border px-3 py-3 text-sm transition active:scale-[.98] ${readerPreferences.font === option.id ? "border-[var(--jade)] bg-[var(--jade-soft)] text-[var(--jade)]" : "border-[var(--line)] text-[var(--muted)] hover:border-[var(--jade)]"}`} style={{ fontFamily: option.stack }}>{option.label}</button>)}</div></div>
          <p className="mt-7 rounded-xl bg-[var(--jade-soft)] px-5 py-4 leading-8 text-[var(--ink)]" style={{ fontFamily: readerFontStack(readerPreferences.font), fontSize: `${readerPreferences.fontSize}px` }}>Gió đêm lướt qua biển mây, ánh kiếm soi sáng con đường trường sinh.</p>
          <label className="mt-8 flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--line)] p-4">
            <input type="checkbox" checked={readerPreferences.dataSaver} onChange={(event) => updateReaderPreferences({ ...readerPreferences, dataSaver: event.target.checked })} className="mt-1 size-4 accent-[var(--jade)]" />
            <span><span className="flex items-center gap-2 text-sm font-medium"><BatteryLow size={18} /> Tiết kiệm 5G & pin</span><span className="mt-1 block text-xs leading-5 text-[var(--muted)]">Giữ cache 6 chương trên máy, chỉ tải bản dịch khi đã có, cache trước tối đa 1 chương và poll chậm hơn. Khi app ở nền, mọi polling dừng lại.</span></span>
          </label>
        </section>

        <section className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 md:p-8"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><DownloadSimple size={20} weight="bold" /></span><div><h2 className="font-semibold">Cài Tàng Thư Các</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">Mở như một app riêng từ Home Screen, giữ app shell để vào lại nhanh hơn khi mạng yếu.</p></div></div>{installed ? <p className="mt-6 text-sm font-medium text-[var(--jade)]">Đã cài trên thiết bị này.</p> : installPrompt ? <button onClick={() => void installApp()} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white active:scale-[.98]"><DownloadSimple size={18} /> Cài lên màn hình chính</button> : <p className="mt-6 text-xs leading-5 text-[var(--muted)]">Trên iPhone/iPad: mở menu Chia sẻ của Safari, chọn “Thêm vào Màn hình chính”. Trên Chrome/Android, nút cài sẽ xuất hiện khi trình duyệt cho phép.</p>}</section>

        {!supabase ? <ConfigHint /> : (
          <section className="mt-6 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6 md:p-8"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><Sparkle size={20} weight="fill" /></span><div><h2 className="font-semibold">Provider trong Worker</h2><p className="mt-1 text-sm leading-6 text-[var(--muted)]">{settings?.configured ? "Worker đã đồng bộ model từ provider." : "Chưa có model cache. Worker sẽ đồng bộ ở lần cron 5 phút kế tiếp."}</p></div></div>{settings?.configured && <><label className="mt-8 block text-sm font-medium">Model</label><select value={model} onChange={(event) => setModel(event.target.value)} disabled={loading} className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)] focus:ring-2 focus:ring-[var(--jade-soft)]"><option value="">Chọn model từ provider</option>{models.map((item) => <option value={item} key={item}>{item}</option>)}</select><p className="mt-2 text-xs leading-5 text-[var(--muted)]">Danh sách được Worker đồng bộ từ endpoint <code>/models</code>; base URL không đi qua Vercel hay trình duyệt.</p><button onClick={saveModel} disabled={!model || loading} className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white active:scale-[.98] disabled:opacity-50">{loading && <CircleNotch className="animate-spin" size={16} />} Lưu model</button></>}{notice && <p className="mt-6 flex items-start gap-2 rounded-xl bg-[var(--jade-soft)] px-4 py-3 text-sm leading-6 text-[var(--jade)]">{notice.includes("lỗi") ? <WarningCircle size={19} className="mt-0.5 shrink-0" /> : <CheckCircle size={19} className="mt-0.5 shrink-0" weight="fill" />}{notice}</p>}</section>
        )}
      </div>
    </main>
  );
}

function ConfigHint() {
  return <section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-6"><h2 className="font-semibold">Thiếu cấu hình Supabase public</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Thêm NEXT_PUBLIC_SUPABASE_URL và NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY trên Vercel rồi deploy lại.</p></section>;
}
