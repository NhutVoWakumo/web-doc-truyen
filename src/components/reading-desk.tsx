"use client";

import { ArrowLeft, ArrowRight, GearSix, List, X } from "@phosphor-icons/react";
import { createClient, type Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

type Book = { id: string; title: string; last_read_external_id: string | null };
type Chapter = { id: string; external_id: string; chapter_number: number | null; title: string; source_text: string | null; translated_text: string | null };
type TranslationResult = { ok: boolean; message: string };

export function ReadingDesk() {
  const supabase = useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && key ? createClient(url, key) : null;
  }, []);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [translationProgress, setTranslationProgress] = useState<{ chapterId: string; receivedChars: number } | null>(null);
  const autoKey = useRef<string | null>(null);
  const autoRunning = useRef(false);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => { setSession(data.session); setAuthReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_, next) => { setSession(next); setAuthReady(true); });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  const loadChapters = useCallback(async (target: Book, preserve = true) => {
    if (!supabase) return;
    setLoading(true);
    const { data, error } = await supabase.from("chapters").select("id,external_id,chapter_number,title,source_text,translated_text").eq("book_id", target.id).order("chapter_number");
    if (error) setNotice(error.message);
    const next = (data ?? []) as Chapter[];
    setChapters(next);
    setChapterId((current) => preserve && current && next.some((chapter) => chapter.id === current) ? current : next.find((chapter) => chapter.external_id === target.last_read_external_id)?.id ?? next[0]?.id ?? null);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !session) return;
    void supabase.from("books").select("id,title,last_read_external_id").order("created_at").limit(1).single().then(({ data, error }) => {
      if (error || !data) { setNotice(error?.message ?? "Không tìm thấy truyện."); setLoading(false); return; }
      const selected = data as Book; setBook(selected); void loadChapters(selected, false);
    });
  }, [supabase, session, loadChapters]);

  const currentIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
  const current = chapters[currentIndex] ?? chapters[0];
  const headers = useCallback(() => ({ authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }), [session]);

  const requestTranslation = useCallback(async (chapter: Chapter, force = false): Promise<TranslationResult> => {
    try {
      const response = await fetch(`/api/chapters/${chapter.id}/translate`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ force }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/x-ndjson") || !response.body) {
        const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
        return { ok: response.ok, message: response.ok ? payload.message ?? "Đã xử lý chương." : payload.error ?? "Không thể dịch chương." };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let result: TranslationResult | null = null;
      const consume = (line: string) => {
        if (!line.trim()) return;
        const event = JSON.parse(line) as { type: string; receivedChars?: number; message?: string; error?: string };
        if (event.type === "started") {
          setTranslationProgress({ chapterId: chapter.id, receivedChars: 0 });
        } else if (event.type === "progress") {
          setTranslationProgress({ chapterId: chapter.id, receivedChars: event.receivedChars ?? 0 });
        } else if (event.type === "done") {
          result = { ok: true, message: event.message ?? "Đã dịch chương." };
        } else if (event.type === "error") {
          result = { ok: false, message: event.error ?? "Không thể dịch chương." };
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) consume(line);
        if (done) break;
      }
      if (buffer.trim()) consume(buffer);
      return result ?? { ok: false, message: "Luồng dịch kết thúc trước khi có kết quả." };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : "Không thể kết nối tới luồng dịch." };
    }
  }, [headers]);

  // Translation is keyed by the selected chapter; including refreshed chapter
  // objects here would restart the same N..N+2 queue after every save.
  /* eslint-disable react-hooks/exhaustive-deps */
  useEffect(() => {
    if (!current || !book || !supabase) return;
    void fetch(`/api/books/${book.id}/progress`, { method: "PUT", headers: headers(), body: JSON.stringify({ externalId: current.external_id, chapterNumber: current.chapter_number }) }).then(async (response) => { if (!response.ok) { const payload = await response.json().catch(() => ({})); setNotice(payload.error ?? "Không lưu được tiến độ đọc."); } });
    const key = `${book.id}:${current.id}`;
    if (autoKey.current === key || autoRunning.current) return;
    autoKey.current = key;
    const targets = chapters.slice(currentIndex, currentIndex + 3).filter((chapter) => chapter.source_text && !chapter.translated_text);
    void (async () => {
      autoRunning.current = true;
      try {
        for (const chapter of targets) {
          const result = await requestTranslation(chapter);
          if (!result.ok) { setNotice(result.message); break; }
        }
        await loadChapters(book);
      } finally {
        setTranslationProgress(null);
        autoRunning.current = false;
      }
    })();
  }, [current?.id, book?.id]);
  /* eslint-enable react-hooks/exhaustive-deps */

  async function login() {
    if (!supabase) return; setBusy(true); setNotice(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setNotice(error.message); setBusy(false);
  }
  async function translate(force: boolean) {
    if (!current || !book) return; setBusy(true); setNotice(null);
    const result = await requestTranslation(current, force);
    setNotice(result.message);
    if (result.ok) await loadChapters(book);
    setTranslationProgress(null); setBusy(false);
  }

  if (!authReady) return <ReaderSkeleton />;
  if (!session) return <Login email={email} password={password} busy={busy} notice={notice} setEmail={setEmail} setPassword={setPassword} submit={login} />;
  return <main className="min-h-[100dvh] bg-[#090c0b] text-stone-100 selection:bg-emerald-300/25">
    <header className="fixed inset-x-0 top-0 z-10 flex h-16 items-center justify-between border-b border-white/8 bg-[#090c0b]/90 px-5 backdrop-blur-xl md:px-10"><button aria-label="Mở mục lục" onClick={() => setMenu(true)} className="grid size-10 place-items-center rounded-full border border-white/10 text-stone-300 transition hover:border-emerald-300/50 hover:text-emerald-200 active:scale-95"><List size={20}/></button><p className="max-w-[55vw] truncate text-sm text-stone-500">{book?.title}</p><Link aria-label="Cài đặt" href="/settings" className="grid size-10 place-items-center rounded-full border border-white/10 text-stone-300 transition hover:border-emerald-300/50"><GearSix size={19}/></Link></header>
    {loading ? <ReaderSkeleton/> : current ? <section key={current.id} className="mx-auto max-w-3xl animate-[fadeIn_.25s_ease-out] px-6 pb-28 pt-28 md:px-10"><div className="mb-14 text-center"><p className="text-xs font-medium tracking-[.24em] text-emerald-300">CHƯƠNG {current.chapter_number}</p><h1 className="mt-4 text-3xl font-semibold tracking-tight text-stone-50 md:text-5xl">{cleanTitle(current.title)}</h1><p className="mt-4 text-sm text-stone-500">{current.translated_text ? "Bản dịch AI" : translationProgress?.chapterId === current.id ? `Đang dịch · đã nhận ${translationProgress.receivedChars.toLocaleString("vi-VN")} ký tự` : "Bản gốc · đang chờ dịch"}</p></div><article className="whitespace-pre-line text-[19px] leading-[2] text-stone-200 md:text-[21px]">{current.translated_text ?? current.source_text}</article><nav className="mt-16 grid grid-cols-2 gap-3 border-t border-white/10 pt-7"><NavButton disabled={currentIndex <= 0} click={() => setChapterId(chapters[currentIndex - 1].id)}><ArrowLeft/> Chương trước</NavButton><NavButton right disabled={currentIndex >= chapters.length - 1} click={() => setChapterId(chapters[currentIndex + 1].id)}>Chương sau <ArrowRight/></NavButton></nav>{notice && <p className="mt-5 text-center text-sm text-amber-200">{notice}</p>}</section> : null}
    {menu && <div className="fixed inset-0 z-20 bg-black/70 backdrop-blur-sm" onClick={() => setMenu(false)}><aside onClick={(event) => event.stopPropagation()} className="ml-auto flex h-full w-full max-w-sm flex-col border-l border-white/10 bg-[#111614] p-5 shadow-2xl"><div className="flex items-center justify-between"><b>Mục lục</b><button aria-label="Đóng" onClick={() => setMenu(false)}><X size={22}/></button></div><div className="mt-5 flex-1 space-y-1 overflow-y-auto">{chapters.map((chapter) => <button key={chapter.id} onClick={() => { setChapterId(chapter.id); setMenu(false); }} className={`block w-full rounded-xl p-3 text-left text-sm transition ${chapter.id === current?.id ? "bg-emerald-300/12 text-emerald-100" : "text-stone-400 hover:bg-white/5"}`}><span className="mr-2 text-xs text-stone-600">{chapter.chapter_number}</span>{cleanTitle(chapter.title)}<span className="float-right text-[10px]">{chapter.translated_text ? "Dịch" : "Gốc"}</span></button>)}</div><button disabled={busy || !current} onClick={() => void translate(Boolean(current?.translated_text))} className="mt-5 rounded-xl bg-emerald-300 px-4 py-3 text-sm font-semibold text-[#082019] transition hover:bg-emerald-200 disabled:opacity-50">{busy ? "Đang dịch…" : current?.translated_text ? "Dịch lại chương này" : "Dịch chương này"}</button></aside></div>}
  </main>;
}

function Login({email,password,busy,notice,setEmail,setPassword,submit}:{email:string;password:string;busy:boolean;notice:string|null;setEmail:(value:string)=>void;setPassword:(value:string)=>void;submit:()=>void}) { return <main className="grid min-h-[100dvh] place-items-center bg-[#090c0b] px-5 text-stone-100"><section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111614] p-7"><h1 className="text-3xl font-semibold">Mở thư khố</h1><p className="mt-2 text-sm text-stone-500">Đăng nhập để tiếp tục đọc.</p><input value={email} onChange={(e)=>setEmail(e.target.value)} type="email" placeholder="Email" className="mt-7 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-emerald-300/50"/><input value={password} onChange={(e)=>setPassword(e.target.value)} type="password" placeholder="Mật khẩu" className="mt-3 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-emerald-300/50"/><button disabled={busy||!email||!password} onClick={submit} className="mt-4 w-full rounded-xl bg-emerald-300 p-3 font-semibold text-[#082019] disabled:opacity-50">{busy?"Đang đăng nhập…":"Đăng nhập"}</button>{notice&&<p className="mt-4 text-sm text-amber-200">{notice}</p>}</section></main> }
function ReaderSkeleton(){return <main className="min-h-[100dvh] animate-pulse bg-[#090c0b] px-6 pt-32"><div className="mx-auto max-w-3xl"><div className="mx-auto h-3 w-28 rounded bg-white/8"/><div className="mx-auto mt-5 h-10 w-2/3 rounded bg-white/8"/><div className="mt-16 space-y-5">{Array.from({length:9},(_,i)=><div key={i} className="h-4 rounded bg-white/6" style={{width:`${82+(i%3)*7}%`}}/>)}</div></div></main>}
function NavButton({disabled,click,right,children}:{disabled:boolean;click:()=>void;right?:boolean;children:ReactNode}){return <button disabled={disabled} onClick={click} className={`flex items-center gap-2 rounded-xl border border-white/10 p-4 text-sm text-stone-300 transition hover:bg-white/5 active:scale-[.98] disabled:opacity-25 ${right?"justify-end":""}`}>{children}</button>}
function cleanTitle(value:string){return value.replace(/^.*?第\s*\d+\s*章\s*/,"").replace(/^第\s*\d+\s*章\s*/,"")}
