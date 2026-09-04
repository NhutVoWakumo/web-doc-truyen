"use client";

import { ArrowLeft, ArrowRight, GearSix, List, X } from "@phosphor-icons/react";
import { type Session } from "@supabase/supabase-js";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import {
  chapterPath,
  forgetChapterDetail,
  readCachedDetail,
  readReaderCache,
  rememberChapterDetail,
  rememberCurrentChapter,
  rememberLibrary,
  summaryFromDetail,
  writeLastReaderPath,
  type Book,
  type ChapterDetail,
  type ChapterSummary,
} from "@/lib/reader-cache";
import {
  readerFontStack,
  readerPreferencesServerSnapshot,
  readerPreferencesSnapshot,
  subscribeReaderPreferences,
} from "@/lib/reader-preferences";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

type TranslationResult = { ok: boolean; message: string };

export function ReadingDesk({ initialChapterNumber = null }: { initialChapterNumber?: number | null }) {
  const pathname = usePathname();
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<ChapterSummary[]>([]);
  const [chapterId, setChapterId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ChapterDetail | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [indexLoading, setIndexLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [translationProgress, setTranslationProgress] = useState<{ chapterId: string; receivedChars: number } | null>(null);
  const [prefetchCycle, setPrefetchCycle] = useState(0);
  const preferences = useSyncExternalStore(subscribeReaderPreferences, readerPreferencesSnapshot, readerPreferencesServerSnapshot);
  const chapterIdRef = useRef<string | null>(null);
  const pathnameRef = useRef(pathname);
  const initialChapterNumberRef = useRef(initialChapterNumber);
  const autoKey = useRef<string | null>(null);
  const autoRunning = useRef(false);
  const activeChapterRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_, next) => {
      setSession(next);
      setAuthReady(true);
      if (!next) {
        setBook(null);
        setChapters([]);
        setChapterId(null);
        setDetail(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    chapterIdRef.current = chapterId;
  }, [chapterId]);

  useEffect(() => {
    if (!supabase || !session) return;
    let active = true;
    const timer = window.setTimeout(() => void (async () => {
      const userId = session.user.id;
      const cached = readReaderCache(userId);
      if (cached) {
        const preferredNumber = routeChapterNumber(pathnameRef.current) ?? initialChapterNumberRef.current ?? cached.currentNumber ?? cached.book.last_read_number;
        const selected = findChapter(cached.chapters, preferredNumber, cached.book.last_read_external_id);
        setBook(cached.book);
        setChapters(cached.chapters);
        setChapterId(selected?.id ?? null);
        setIndexLoading(false);
      } else {
        setIndexLoading(true);
      }

      const { data: bookData, error: bookError } = await supabase
        .from("books")
        .select("id,title,last_read_external_id,last_read_number")
        .order("created_at")
        .limit(1)
        .single();
      if (!active) return;
      if (bookError || !bookData) {
        setNotice(bookError?.message ?? "Không tìm thấy truyện.");
        setIndexLoading(false);
        return;
      }

      const selectedBook = bookData as Book;
      const { data: chapterData, error: chapterError } = await supabase
        .from("chapters")
        .select("id,external_id,chapter_number,title,translation_status")
        .eq("book_id", selectedBook.id)
        .order("chapter_number");
      if (!active) return;
      if (chapterError) {
        setNotice(chapterError.message);
        setIndexLoading(false);
        return;
      }

      const next = (chapterData ?? []) as ChapterSummary[];
      const currentNumber = next.find((chapter) => chapter.id === chapterIdRef.current)?.chapter_number ?? null;
      const preferredNumber = routeChapterNumber(window.location.pathname) ?? initialChapterNumberRef.current ?? currentNumber ?? cached?.currentNumber ?? selectedBook.last_read_number;
      const selected = findChapter(next, preferredNumber, selectedBook.last_read_external_id);
      setBook(selectedBook);
      setChapters(next);
      setChapterId(selected?.id ?? null);
      setIndexLoading(false);
      rememberLibrary(userId, selectedBook, next, selected?.chapter_number ?? null);
      if (selected) replaceReaderUrl(selected.chapter_number);
    })(), 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [session, supabase]);

  useEffect(() => {
    const number = routeChapterNumber(pathname);
    if (!number || !chapters.length) return;
    const selected = chapters.find((chapter) => chapter.chapter_number === number);
    if (selected && selected.id !== chapterIdRef.current) setChapterId(selected.id);
  }, [pathname, chapters]);

  const currentIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
  const current = currentIndex >= 0 ? chapters[currentIndex] : null;
  const headers = useCallback(() => ({ authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" }), [session]);

  useEffect(() => {
    if (!menu || !current?.id) return;

    const frame = window.requestAnimationFrame(() => {
      activeChapterRef.current?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [menu, current?.id]);

  const loadChapterDetail = useCallback(async (chapter: ChapterSummary, options: { force?: boolean; display?: boolean } = {}) => {
    if (!supabase || !session) return null;
    const { force = false, display = true } = options;
    const cached = readCachedDetail(session.user.id, chapter.id);
    const cacheMatches = cached && cached.title === chapter.title && cached.translation_status === chapter.translation_status;
    if (cacheMatches && !force) {
      if (display && chapterIdRef.current === chapter.id) {
        setDetail(cached);
        setContentLoading(false);
      }
      return cached;
    }

    if (display && chapterIdRef.current === chapter.id) {
      setDetail(cached ?? null);
      setContentLoading(true);
    }
    const { data, error } = await supabase
      .from("chapters")
      .select("id,external_id,chapter_number,title,translation_status,source_text,translated_text")
      .eq("id", chapter.id)
      .single();
    if (error || !data) {
      setNotice(error?.message ?? "Không tải được nội dung chương.");
      if (display && chapterIdRef.current === chapter.id) setContentLoading(false);
      return null;
    }
    const next = data as ChapterDetail;
    rememberChapterDetail(session.user.id, next);
    setChapters((items) => items.map((item) => item.id === next.id ? summaryFromDetail(next) : item));
    if (display && chapterIdRef.current === next.id) {
      setDetail(next);
      setContentLoading(false);
    }
    return next;
  }, [session, supabase]);

  useEffect(() => {
    if (!current) return;
    const timer = window.setTimeout(() => void loadChapterDetail(current, { display: true }), 0);
    return () => window.clearTimeout(timer);
  }, [current, loadChapterDetail]);

  useEffect(() => {
    if (!current || !book || !session) return;
    rememberCurrentChapter(session.user.id, current.chapter_number);
    writeLastReaderPath(current.chapter_number);
    void fetch(`/api/books/${book.id}/progress`, {
      method: "PUT",
      headers: headers(),
      body: JSON.stringify({ externalId: current.external_id, chapterNumber: current.chapter_number }),
    }).then(async (response) => {
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        setNotice(payload.error ?? "Không lưu được tiến độ đọc.");
      }
    });
  }, [current, book, session, headers]);

  const requestTranslation = useCallback(async (chapter: ChapterSummary, force = false): Promise<TranslationResult> => {
    try {
      const response = await fetch(`/api/chapters/${chapter.id}/translate`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ force }),
      });
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/x-ndjson") || !response.body) {
        const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
        return { ok: response.ok, message: response.ok ? payload.message ?? "Đã xử lý chương." : payload.error ?? payload.message ?? "Không thể dịch chương." };
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let result: TranslationResult | null = null;
      const consume = (line: string) => {
        if (!line.trim()) return;
        const event = JSON.parse(line) as { type: string; receivedChars?: number; message?: string; error?: string };
        if (event.type === "started") setTranslationProgress({ chapterId: chapter.id, receivedChars: 0 });
        if (event.type === "progress") setTranslationProgress({ chapterId: chapter.id, receivedChars: event.receivedChars ?? 0 });
        if (event.type === "done") result = { ok: true, message: event.message ?? "Đã dịch chương." };
        if (event.type === "error") result = { ok: false, message: event.error ?? "Không thể dịch chương." };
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

  useEffect(() => {
    if (!current || !book || !session || currentIndex < 0) return;
    const key = `${book.id}:${current.id}`;
    if (autoKey.current === key || autoRunning.current) return;
    autoKey.current = key;
    const windowChapters = chapters.slice(currentIndex, currentIndex + 3);
    if (!windowChapters.length) return;

    void (async () => {
      autoRunning.current = true;
      try {
        for (const chapter of windowChapters) {
          if (chapter.translation_status !== "ready") {
            const result = await requestTranslation(chapter);
            if (!result.ok) {
              setNotice(result.message);
              break;
            }
            forgetChapterDetail(session.user.id, chapter.id);
          }
          await loadChapterDetail(chapter, { force: chapter.translation_status !== "ready", display: chapter.id === chapterIdRef.current });
        }
      } finally {
        setTranslationProgress(null);
        autoRunning.current = false;
        setPrefetchCycle((cycle) => cycle + 1);
      }
    })();
  }, [current, book, session, currentIndex, chapters, loadChapterDetail, requestTranslation, prefetchCycle]);

  function openChapter(chapter: ChapterSummary) {
    if (!chapter.chapter_number) return;
    const cached = session ? readCachedDetail(session.user.id, chapter.id) : null;
    setDetail(cached);
    setContentLoading(!cached);
    setChapterId(chapter.id);
    setNotice(null);
    setMenu(false);
    writeLastReaderPath(chapter.chapter_number);
    window.history.pushState(null, "", chapterPath(chapter.chapter_number));
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  async function login() {
    if (!supabase) return;
    setBusy(true);
    setNotice(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setNotice(error.message);
    setBusy(false);
  }

  async function translate(force: boolean) {
    if (!current || !session) return;
    setBusy(true);
    setNotice(null);
    const result = await requestTranslation(current, force);
    setNotice(result.message);
    if (result.ok) {
      forgetChapterDetail(session.user.id, current.id);
      await loadChapterDetail(current, { force: true, display: true });
    }
    setTranslationProgress(null);
    setBusy(false);
  }

  if (!authReady) return <ReaderSkeleton />;
  if (!session) return <Login email={email} password={password} busy={busy} notice={notice} setEmail={setEmail} setPassword={setPassword} submit={login} />;
  if (indexLoading && !chapters.length) return <ReaderSkeleton />;
  if (!current && !indexLoading) return <EmptyLibrary notice={notice} />;

  const renderedDetail = detail?.id === current?.id ? detail : null;
  const translated = Boolean(renderedDetail?.translated_text);

  return (
    <main className="min-h-[100dvh] bg-[#090c0b] text-stone-100 selection:bg-emerald-300/25">
      <header className="fixed inset-x-0 top-0 z-10 flex h-16 items-center justify-between border-b border-white/8 bg-[#090c0b]/90 px-5 backdrop-blur-xl md:px-10">
        <button aria-label="Mở mục lục" onClick={() => setMenu(true)} className="grid size-10 place-items-center rounded-full border border-white/10 text-stone-300 transition hover:border-emerald-300/50 hover:text-emerald-200 active:scale-95"><List size={20} /></button>
        <p className="max-w-[55vw] truncate text-sm text-stone-500">{book?.title}</p>
        <Link aria-label="Cài đặt" href="/settings" onClick={() => writeLastReaderPath(current?.chapter_number ?? null)} className="grid size-10 place-items-center rounded-full border border-white/10 text-stone-300 transition hover:border-emerald-300/50 active:scale-95"><GearSix size={19} /></Link>
      </header>

      {current && (
        <section key={current.id} className="mx-auto max-w-3xl animate-[fadeIn_.2s_ease-out] px-6 pb-28 pt-24 md:px-10">
          <div className="mb-12 text-center">
            <p className="text-xs font-medium tracking-[.24em] text-emerald-300">CHƯƠNG {current.chapter_number}</p>
            <h1 className="mt-4 text-3xl font-semibold tracking-tight text-stone-50 md:text-5xl">{cleanTitle(current.title)}</h1>
            <p className="mt-4 text-sm text-stone-500">
              {translated
                ? "Bản dịch AI"
                : translationProgress?.chapterId === current.id
                  ? `Đang dịch, đã nhận ${translationProgress.receivedChars.toLocaleString("vi-VN")} ký tự`
                  : "Bản gốc, đang chờ dịch"}
            </p>
          </div>

          {contentLoading && !renderedDetail
            ? <ContentSkeleton />
            : <article
                className="whitespace-pre-line text-stone-200"
                style={{
                  fontFamily: readerFontStack(preferences.font),
                  fontSize: `${preferences.fontSize}px`,
                  lineHeight: 2,
                  textWrap: "pretty",
                }}
              >
                {renderedDetail?.translated_text ?? renderedDetail?.source_text ?? "Chương này chưa có nội dung."}
              </article>}

          <nav className="mt-16 grid grid-cols-2 gap-3 border-t border-white/10 pt-7">
            <NavButton disabled={currentIndex <= 0} click={() => openChapter(chapters[currentIndex - 1])}><ArrowLeft /> Chương trước</NavButton>
            <NavButton right disabled={currentIndex >= chapters.length - 1} click={() => openChapter(chapters[currentIndex + 1])}>Chương sau <ArrowRight /></NavButton>
          </nav>
          {notice && <p className="mt-5 text-center text-sm text-amber-200">{notice}</p>}
        </section>
      )}

      {menu && (
        <div className="fixed inset-0 z-20 bg-black/70 backdrop-blur-sm" onClick={() => setMenu(false)}>
          <aside onClick={(event) => event.stopPropagation()} className="ml-auto flex h-full w-full max-w-sm flex-col border-l border-white/10 bg-[#111614] shadow-2xl">
            <div className="border-b border-white/8 px-5 pb-4 pt-5">
              <div className="flex items-center justify-between"><div><h2 className="font-semibold text-stone-100">Mục lục</h2><p className="mt-1 text-xs text-stone-500">{chapters.length.toLocaleString("vi-VN")} chương</p></div><button aria-label="Đóng" onClick={() => setMenu(false)} className="rounded-lg p-2 text-stone-400 transition hover:bg-white/5 hover:text-stone-100 active:scale-95"><X size={22} /></button></div>
              {current && <div className="mt-4 rounded-xl border border-emerald-300/20 bg-emerald-300/8 px-3 py-2 text-sm text-emerald-100"><span className="text-emerald-300">Đang đọc</span><span className="mx-2 text-emerald-100/35">/</span>Chương {current.chapter_number}</div>}
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain px-3 py-3">
              <div className="space-y-1.5">
                {chapters.map((chapter) => {
                  const active = chapter.id === current?.id;
                  const status = chapter.translation_status === "ready" ? "Đã dịch" : chapter.translation_status === "translating" ? "Đang dịch" : "Bản gốc";
                  const statusStyle = chapter.translation_status === "ready"
                    ? "bg-emerald-300/10 text-emerald-200"
                    : chapter.translation_status === "translating"
                      ? "bg-amber-200/10 text-amber-100"
                      : "bg-white/5 text-stone-500";

                  return (
                    <button
                      key={chapter.id}
                      ref={active ? activeChapterRef : null}
                      aria-current={active ? "page" : undefined}
                      onClick={() => openChapter(chapter)}
                      className={`group grid w-full grid-cols-[3.75rem_minmax(0,1fr)] gap-3 rounded-xl border p-3 text-left transition duration-200 active:scale-[.99] ${active ? "border-emerald-300/35 bg-emerald-300/10 text-stone-50 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]" : "border-transparent text-stone-400 hover:border-white/8 hover:bg-white/[0.035]"}`}
                    >
                      <span className={`pt-0.5 text-xs font-medium tabular-nums ${active ? "text-emerald-200" : "text-stone-600 group-hover:text-stone-500"}`}>Chương {chapter.chapter_number}</span>
                      <span className="min-w-0">
                        <span className={`block truncate text-sm leading-5 ${active ? "font-medium" : ""}`}>{cleanTitle(chapter.title) || "Không có tiêu đề"}</span>
                        <span className={`mt-1.5 inline-flex rounded-md px-1.5 py-0.5 text-[10px] font-medium ${statusStyle}`}>{status}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="border-t border-white/8 p-5">
            <button disabled={busy || !current} onClick={() => void translate(current?.translation_status === "ready")} className="w-full rounded-xl bg-emerald-300 px-4 py-3 text-sm font-semibold text-[#082019] transition hover:bg-emerald-200 active:scale-[.99] disabled:opacity-50">
              {busy ? "Đang dịch…" : current?.translation_status === "ready" ? "Dịch lại chương này" : "Dịch chương này"}
            </button>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}

function routeChapterNumber(pathname: string) {
  const match = pathname.match(/^\/chapters\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function findChapter(chapters: ChapterSummary[], preferredNumber: number | null, externalId: string | null) {
  return chapters.find((chapter) => chapter.chapter_number === preferredNumber)
    ?? chapters.find((chapter) => chapter.external_id === externalId)
    ?? chapters[0]
    ?? null;
}

function replaceReaderUrl(chapterNumber: number | null) {
  if (!chapterNumber) return;
  const next = chapterPath(chapterNumber);
  writeLastReaderPath(chapterNumber);
  if (window.location.pathname !== next) window.history.replaceState(null, "", next);
}

function Login({ email, password, busy, notice, setEmail, setPassword, submit }: { email: string; password: string; busy: boolean; notice: string | null; setEmail: (value: string) => void; setPassword: (value: string) => void; submit: () => void }) {
  return <main className="grid min-h-[100dvh] place-items-center bg-[#090c0b] px-5 text-stone-100"><section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111614] p-7"><h1 className="text-3xl font-semibold">Mở thư khố</h1><p className="mt-2 text-sm text-stone-500">Đăng nhập để tiếp tục đọc.</p><label className="mt-7 block text-sm text-stone-300">Email</label><input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-emerald-300/50" /><label className="mt-4 block text-sm text-stone-300">Mật khẩu</label><input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 px-4 py-3 outline-none focus:border-emerald-300/50" /><button disabled={busy || !email || !password} onClick={submit} className="mt-5 w-full rounded-xl bg-emerald-300 p-3 font-semibold text-[#082019] active:scale-[.99] disabled:opacity-50">{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button>{notice && <p className="mt-4 text-sm text-amber-200">{notice}</p>}</section></main>;
}

function ReaderSkeleton() {
  return <main className="min-h-[100dvh] animate-pulse bg-[#090c0b] px-6 pt-28"><div className="mx-auto max-w-3xl"><div className="mx-auto h-3 w-28 rounded bg-white/8" /><div className="mx-auto mt-5 h-10 w-2/3 rounded bg-white/8" /><div className="mt-14 space-y-5">{Array.from({ length: 9 }, (_, index) => <div key={index} className="h-4 rounded bg-white/6" style={{ width: `${82 + (index % 3) * 7}%` }} />)}</div></div></main>;
}

function ContentSkeleton() {
  return <div className="animate-pulse space-y-5" aria-label="Đang tải nội dung chương">{Array.from({ length: 10 }, (_, index) => <div key={index} className="h-4 rounded bg-white/6" style={{ width: `${78 + (index % 4) * 6}%` }} />)}</div>;
}

function EmptyLibrary({ notice }: { notice: string | null }) {
  return <main className="grid min-h-[100dvh] place-items-center bg-[#090c0b] px-6 text-center text-stone-100"><div><h1 className="text-2xl font-semibold">Chưa có chương để đọc</h1><p className="mt-3 text-sm text-stone-500">{notice ?? "Hãy kiểm tra lại dữ liệu truyện."}</p></div></main>;
}

function NavButton({ disabled, click, right, children }: { disabled: boolean; click: () => void; right?: boolean; children: ReactNode }) {
  return <button disabled={disabled} onClick={click} className={`flex items-center gap-2 rounded-xl border border-white/10 p-4 text-sm text-stone-300 transition hover:bg-white/5 active:scale-[.98] disabled:opacity-25 ${right ? "justify-end" : ""}`}>{children}</button>;
}

function cleanTitle(value: string) {
  return value.replace(/^.*?第\s*\d+\s*章\s*/, "").replace(/^第\s*\d+\s*章\s*/, "");
}
