"use client";

import { ArrowClockwise, ArrowRight, BookOpenText, GearSix, List, Plus, Sparkle, X } from "@phosphor-icons/react";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

type Book = { id: string; title: string; last_read_number: number | null };
type Chapter = { id: string; external_id: string; chapter_number: number | null; title: string; source_text: string | null; translated_text: string | null; translation_status: "queued" | "translating" | "ready" | "failed" };

export function ReadingDesk() {
  const supabase = useMemo<SupabaseClient | null>(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && key ? createClient(url, key) : null;
  }, []);
  const [session, setSession] = useState<Session | null>(null);
  const [books, setBooks] = useState<Book[]>([]);
  const [bookId, setBookId] = useState<string | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [email, setEmail] = useState("");
  const [url, setUrl] = useState("https://m.xsw.tw/1713265/255145740.html");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState<"Nhỏ" | "Vừa" | "Lớn">("Vừa");
  const prefetchAttempted = useRef<string | null>(null);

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
    const { data: listener } = supabase.auth.onAuthStateChange((_, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, [supabase]);

  // Loading follows the authenticated user and the selected book.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (session && supabase) void loadBooks(); }, [session, supabase]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (bookId && supabase) void loadChapters(bookId); }, [bookId, supabase]);

  async function loadBooks() {
    if (!supabase) return;
    const { data, error } = await supabase.from("books").select("id,title,last_read_number").order("created_at", { ascending: false });
    if (error) return setNotice(error.message);
    const nextBooks = (data ?? []) as Book[];
    setBooks(nextBooks);
    setBookId((current) => current && nextBooks.some((book) => book.id === current) ? current : nextBooks[0]?.id ?? null);
  }

  async function loadChapters(targetBookId: string) {
    if (!supabase) return;
    const { data, error } = await supabase.from("chapters").select("id,external_id,chapter_number,title,source_text,translated_text,translation_status").eq("book_id", targetBookId).order("chapter_number", { ascending: true, nullsFirst: true });
    if (error) return setNotice(error.message);
    const nextChapters = (data ?? []) as Chapter[];
    setChapters(nextChapters);
    setChapterId((current) => current && nextChapters.some((chapter) => chapter.id === current) ? current : nextChapters[0]?.id ?? null);
  }

  function authHeaders() { return { authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }; }
  async function sendMagicLink(password: string) {
    if (!supabase || !email || !password) return;
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setNotice(error ? error.message : null);
    setBusy(false);
  }
  async function importBook() {
    setBusy(true); setNotice(null);
    const response = await fetch("/api/books/import", { method: "POST", headers: authHeaders(), body: JSON.stringify({ chapterUrl: url }) });
    const payload = await response.json() as { bookId?: string; message?: string; error?: string };
    setBusy(false); if (!response.ok) return setNotice(payload.error ?? "Không thể thêm truyện.");
    await loadBooks(); setBookId(payload.bookId ?? null); setShowImport(false); setNotice(payload.message ?? "Đã xếp hàng lấy chương.");
  }
  async function crawlMore() {
    if (!bookId) return; setBusy(true); setNotice(null);
    const response = await fetch(`/api/books/${bookId}/crawl`, { method: "POST", headers: authHeaders() }); const payload = await response.json() as { message?: string; error?: string };
    setBusy(false); if (!response.ok) return setNotice(payload.error ?? "Không thể crawl."); setNotice(payload.message ?? "Đã xếp hàng lấy chương.");
  }
  async function translateCurrent() {
    if (!chapterId) return; setBusy(true); setNotice(null);
    const response = await fetch(`/api/chapters/${chapterId}/translate`, { method: "POST", headers: authHeaders() }); const payload = await response.json() as { message?: string; error?: string };
    setBusy(false); if (!response.ok) return setNotice(payload.error ?? "Không thể dịch chương."); setNotice(payload.message ?? "Đã xếp hàng dịch chương này.");
  }

  useEffect(() => {
    if (!supabase || !session || !bookId || !chapterId || !chapters.length) return;
    const currentIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    const currentChapter = chapters[currentIndex];
    if (!currentChapter) return;
    void supabase.from("books").update({ last_read_external_id: currentChapter.external_id, last_read_number: currentChapter.chapter_number, updated_at: new Date().toISOString() }).eq("id", bookId);
    if (currentIndex < chapters.length - 2 || prefetchAttempted.current === `${bookId}:${chapters.length}`) return;
    prefetchAttempted.current = `${bookId}:${chapters.length}`;
    void fetch(`/api/books/${bookId}/crawl`, { method: "POST", headers: authHeaders() })
      .then((response) => response.json().then((payload: { message?: string }) => ({ response, payload })))
      .then(({ response, payload }) => { if (response.ok && payload.message) setNotice(payload.message); })
      .catch(() => undefined);
  // authHeaders is intentionally recreated; session token is the dependency that matters.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, chapterId, chapters, session, supabase]);

  const current = chapters.find((chapter) => chapter.id === chapterId) ?? chapters[0];
  const currentBook = books.find((book) => book.id === bookId);
  const textSize = fontSize === "Nhỏ" ? "text-[18px]" : fontSize === "Lớn" ? "text-[22px]" : "text-[20px]";
  const content = current?.translated_text ?? current?.source_text;

  return <main className="min-h-[100dvh] bg-[var(--paper)]"><header className="mx-auto flex h-[68px] max-w-[1440px] items-center justify-between border-b border-[var(--line)] px-5 md:px-10"><Link className="flex items-center gap-3 text-[var(--ink)] no-underline" href="/"><span className="grid size-9 place-items-center rounded-xl bg-[var(--night)] text-[var(--jade)]"><BookOpenText size={21} weight="duotone" /></span><span className="text-[15px] font-semibold">Tàng Thư Các</span></Link><div className="flex items-center gap-2"><button onClick={() => setShowImport(true)} className="hidden items-center gap-2 rounded-xl bg-[var(--jade)] px-3 py-2 text-sm font-semibold text-white md:flex"><Plus size={17} /> Thêm truyện</button><Link href="/settings" aria-label="Cài đặt" className="grid size-9 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--jade-soft)]"><GearSix size={20} /></Link></div></header>
    {!session ? <Login email={email} setEmail={setEmail} onSubmit={sendMagicLink} busy={busy} notice={notice} /> : <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[256px_minmax(0,1fr)_286px]"><aside className="hidden min-h-[calc(100dvh-68px)] border-r border-[var(--line)] px-5 py-7 lg:block"><div className="mb-5 flex items-center justify-between"><p className="text-xs font-semibold tracking-[0.16em] text-[var(--muted)]">THƯ KHỐ</p><button onClick={() => setShowImport(true)} className="grid size-8 place-items-center rounded-lg text-[var(--jade)] hover:bg-[var(--jade-soft)]"><Plus size={19} /></button></div>{books.length ? books.map((book) => <button key={book.id} onClick={() => setBookId(book.id)} className={`mb-1 w-full rounded-xl px-3 py-3 text-left text-sm ${book.id === bookId ? "bg-[var(--jade-soft)] font-medium text-[var(--jade)]" : "text-[var(--muted)] hover:bg-[var(--panel)]"}`}>{book.title}</button>) : <p className="text-sm leading-6 text-[var(--muted)]">Chưa có truyện. Thêm bằng URL chương cuối bạn đã đọc.</p>}</aside><section className="min-w-0 px-5 pb-14 pt-8 md:px-12 lg:px-16"><div className="mx-auto max-w-[720px]"><div className="flex items-center justify-between text-sm text-[var(--muted)]"><span className="flex items-center gap-2"><List size={18} /> {currentBook?.title ?? "Thư khố trống"}</span><button onClick={() => setShowImport(true)} className="text-[var(--jade)] hover:underline">Thêm URL</button></div>{current ? <><div className="mt-12 text-center"><p className="text-sm font-medium text-[var(--jade)]">CHƯƠNG {current.chapter_number ?? "-"}</p><h1 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">{cleanTitle(current.title)}</h1><p className="mt-4 text-sm text-[var(--muted)]">{current.translated_text ? "Bản dịch AI" : "Bản gốc đang chờ dịch"}</p></div><article className={`reader-copy mx-auto mt-12 max-w-[640px] whitespace-pre-line ${textSize} leading-[1.9] text-[var(--ink)]`}>{content || "Chương chưa có nội dung."}</article><div className="mt-12 flex items-center justify-between border-y border-[var(--line)] py-5"><button disabled className="text-sm text-[var(--muted)]">Chương trước</button><button onClick={translateCurrent} disabled={busy || Boolean(current.translated_text)} className="flex items-center gap-2 text-sm font-semibold text-[var(--jade)] disabled:text-[var(--muted)]">{current.translated_text ? "Đã dịch" : "Dịch chương này"} <ArrowRight size={17} /></button></div></> : <Empty onImport={() => setShowImport(true)} />}</div></section><aside className="border-t border-[var(--line)] px-5 py-7 lg:min-h-[calc(100dvh-68px)] lg:border-l lg:border-t-0"><div className="flex items-center justify-between"><h2 className="text-base font-semibold">Hành trình đọc</h2><button onClick={crawlMore} disabled={!bookId || busy} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--jade)] hover:bg-[var(--jade-soft)] disabled:opacity-50"><ArrowClockwise className={busy ? "animate-spin" : ""} size={16} /> Crawl ngay</button></div><div className="mt-5 rounded-2xl bg-[var(--night)] p-5 text-[#edf5f0]"><p className="text-xs font-semibold tracking-[0.13em] text-[#a6c7bd]">HIỆN TẠI</p><p className="mt-3 text-2xl font-semibold">{current ? `Chương ${current.chapter_number}` : "Chưa có chương"}</p><p className="mt-1 text-sm text-[#b6ccc5]">Mỗi lần crawl sẽ thêm tối đa 5 chương tiếp theo.</p></div><div className="mt-8"><h3 className="mb-3 text-sm font-semibold">Đã lấy về</h3><div className="space-y-1">{chapters.slice(-8).reverse().map((chapter) => <button key={chapter.id} onClick={() => setChapterId(chapter.id)} className={`flex w-full items-center justify-between rounded-xl px-3 py-3 text-left ${chapter.id === current?.id ? "bg-[var(--jade-soft)]" : "hover:bg-[var(--panel)]"}`}><span className="truncate text-sm"><span className="mr-2 text-xs text-[var(--muted)]">{chapter.chapter_number}</span>{cleanTitle(chapter.title)}</span><span className="ml-2 shrink-0 text-[11px] text-[var(--muted)]">{chapter.translated_text ? "Đã dịch" : "Chờ dịch"}</span></button>)}</div></div><div className="mt-7 flex items-center gap-2 text-xs text-[var(--muted)]"><span>Cỡ chữ</span>{(["Nhỏ", "Vừa", "Lớn"] as const).map((size) => <button key={size} onClick={() => setFontSize(size)} className={fontSize === size ? "rounded bg-[var(--jade-soft)] px-2 py-1 text-[var(--jade)]" : "px-1"}>{size}</button>)}</div>{notice && <p className="mt-5 rounded-xl bg-[var(--jade-soft)] p-3 text-xs leading-5 text-[var(--jade)]">{notice}</p>}</aside></div>}{showImport && <ImportDialog url={url} setUrl={setUrl} busy={busy} notice={notice} close={() => setShowImport(false)} submit={importBook} />}</main>;
}

function Login({ email, setEmail, onSubmit, busy, notice }: { email: string; setEmail: (value: string) => void; onSubmit: (password: string) => void; busy: boolean; notice: string | null }) { const [password, setPassword] = useState(""); return <section className="mx-auto grid min-h-[calc(100dvh-68px)] max-w-xl place-items-center px-5"><div className="w-full rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-7"><span className="grid size-11 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><Sparkle size={22} weight="fill" /></span><h1 className="mt-6 text-3xl font-semibold">Mở thư khố của bạn</h1><p className="mt-3 text-sm leading-6 text-[var(--muted)]">Đăng nhập bằng email và mật khẩu đã được cấp để mở thư khố riêng tư.</p><label className="mt-6 block text-sm font-medium">Email</label><input value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)]" placeholder="you@example.com" type="email" autoComplete="email" /><label className="mt-4 block text-sm font-medium">Mật khẩu</label><input value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)]" type="password" autoComplete="current-password" /><button onClick={() => onSubmit(password)} disabled={!email || !password || busy} className="mt-5 w-full rounded-xl bg-[var(--jade)] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Đang đăng nhập..." : "Đăng nhập"}</button><Link href="/signup" className="mt-4 block text-center text-sm font-medium text-[var(--jade)] hover:underline">Chưa có tài khoản? Tạo tài khoản</Link>{notice && <p className="mt-4 text-sm text-[var(--jade)]">{notice}</p>}</div></section>; }
function Empty({ onImport }: { onImport: () => void }) { return <div className="mt-24 text-center"><BookOpenText size={38} className="mx-auto text-[var(--jade)]" /><h1 className="mt-5 text-3xl font-semibold">Bắt đầu từ chương bạn đang đọc</h1><p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[var(--muted)]">Dán URL chương cuối cùng. Worker sẽ lấy chương đó và tối đa hai chương tiếp theo.</p><button onClick={onImport} className="mt-6 rounded-xl bg-[var(--jade)] px-4 py-3 text-sm font-semibold text-white">Thêm truyện</button></div>; }
function ImportDialog({ url, setUrl, busy, notice, close, submit }: { url: string; setUrl: (value: string) => void; busy: boolean; notice: string | null; close: () => void; submit: () => void }) { return <div className="fixed inset-0 z-20 grid place-items-center bg-[#102020]/45 p-5 backdrop-blur-sm"><div className="w-full max-w-[520px] rounded-2xl bg-[var(--panel)] p-6 shadow-2xl"><div className="flex justify-between gap-5"><div><h2 className="text-xl font-semibold">Theo dõi từ chương đang đọc</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Worker lấy tối đa 3 chương và tự dịch khi bạn đã chọn model.</p></div><button onClick={close} className="text-[var(--muted)]"><X size={20} /></button></div><input value={url} onChange={(event) => setUrl(event.target.value)} className="mt-6 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 text-sm outline-none focus:border-[var(--jade)]" /><div className="mt-6 flex justify-end gap-3"><button onClick={close} className="px-4 py-2 text-sm text-[var(--muted)]">Hủy</button><button onClick={submit} disabled={busy || !url} className="rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Đang xếp hàng..." : "Thêm truyện"}</button></div>{notice && <p className="mt-4 text-sm text-[var(--jade)]">{notice}</p>}</div></div>; }
function cleanTitle(title: string) { return title.replace(/^第\s*\d+\s*章\s*/, ""); }
