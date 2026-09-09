"use client";

import { BookOpen, FileArrowUp, Globe, Plus, Pulse } from "@phosphor-icons/react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseEpub } from "@/lib/epub-import";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

type Book = { id: string; title: string; source_domain: string; last_read_number: number | null; updated_at: string };

export function LibraryDesk() {
  const supabase = useMemo(() => getSupabaseBrowserClient(), []);
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [books, setBooks] = useState<Book[]>([]);
  const [dialog, setDialog] = useState<"url" | "epub" | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data } = supabase.auth.onAuthStateChange((_, next) => { setSession(next); setReady(true); });
    return () => data.subscription.unsubscribe();
  }, [supabase]);
  useEffect(() => {
    if (!supabase || !session) return;
    void supabase.from("books").select("id,title,source_domain,last_read_number,updated_at").order("updated_at", { ascending: false }).then(({ data, error }) => {
      if (error) setNotice(error.message);
      else setBooks((data ?? []) as Book[]);
    });
  }, [session, supabase]);

  const tokenHeaders = () => ({ authorization: `Bearer ${session?.access_token ?? ""}`, "content-type": "application/json" });
  const startUrlImport = async () => {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/books/import", { method: "POST", headers: tokenHeaders(), body: JSON.stringify({ chapterUrl: url }) });
      const result = await response.json() as { bookId?: string; error?: string };
      if (!response.ok || !result.bookId) throw new Error(result.error ?? "Không thể thêm truyện.");
      router.push(`/books/${result.bookId}`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Không thể thêm truyện."); setBusy(false); }
  };
  const importEpub = async (file: File) => {
    setBusy(true); setNotice(null);
    try {
      const epub = await parseEpub(file);
      const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      const importKey = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
      const createResponse = await fetch("/api/books/epub", { method: "POST", headers: tokenHeaders(), body: JSON.stringify({ title: epub.title, importKey }) });
      const created = await createResponse.json() as { bookId?: string; error?: string };
      if (!createResponse.ok || !created.bookId) throw new Error(created.error ?? "Không thể tạo sách EPUB.");
      const batchSize = 60;
      for (let start = 0; start < epub.chapters.length; start += batchSize) {
        setNotice(`Đang nhập EPUB — ${Math.min(start, epub.chapters.length).toLocaleString("vi-VN")} / ${epub.chapters.length.toLocaleString("vi-VN")} chương`);
        const response = await fetch("/api/books/epub", { method: "POST", headers: tokenHeaders(), body: JSON.stringify({ bookId: created.bookId, chapterOffset: start, chapters: epub.chapters.slice(start, start + batchSize) }) });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? "Không thể lưu một lô chương EPUB.");
      }
      setNotice(`Đã nhập ${epub.chapters.length.toLocaleString("vi-VN")} chương. Đang mở không gian đọc…`);
      router.push(`/books/${created.bookId}`);
    } catch (error) { setNotice(error instanceof Error ? error.message : "Không thể nhập EPUB."); setBusy(false); }
  };

  if (!ready) return <main className="library-shell"><p>Đang mở thư khố…</p></main>;
  if (!session) return <main className="library-shell"><section className="library-empty"><h1>Đăng nhập để mở thư khố</h1><p>Quay lại trang đọc để đăng nhập.</p><Link href="/chapters/3047" className="library-action">Mở trang đọc</Link></section></main>;
  return <main className="library-shell"><header className="library-header"><div><p className="library-eyebrow">Tàng Thư Các</p><h1>Thư viện của bạn</h1><p>Chọn một bộ để đọc tiếp, hoặc nhập nguồn mới.</p></div><button onClick={() => setDialog("url")} className="library-action"><Plus size={18} /> Thêm truyện</button></header><section className="library-grid">{books.map((book) => <article key={book.id} className="library-book"><Link href={`/books/${book.id}${book.last_read_number ? `/chapters/${book.last_read_number}` : ""}`} className="library-book__read"><span className="library-book__mark"><BookOpen size={23} /></span><span className="library-book__source">{book.source_domain === "epub" ? "EPUB cá nhân" : book.source_domain}</span><strong>{book.title}</strong><small>{book.last_read_number ? `Đọc tiếp chương ${book.last_read_number}` : "Bắt đầu đọc"}</small></Link><Link href={`/books/${book.id}/monitor`} className="library-book__monitor"><Pulse size={16} /> Theo dõi</Link></article>)}{!books.length && <div className="library-empty"><h2>Thư viện đang trống</h2><p>Nhập từ một URL chương hoặc một tệp EPUB của bạn.</p></div>}</section>{notice && <p className="library-notice">{notice}</p>}{dialog && <div className="library-scrim" onClick={() => !busy && setDialog(null)}><section className="library-dialog" onClick={(event) => event.stopPropagation()}><button className="library-close" onClick={() => !busy && setDialog(null)}>×</button><p className="library-eyebrow">Nhập truyện</p><h2>Thêm vào thư viện</h2><div className="library-import-options"><button onClick={() => setDialog("url")} className={dialog === "url" ? "is-active" : ""}><Globe size={20} /> Từ website</button><button onClick={() => setDialog("epub")} className={dialog === "epub" ? "is-active" : ""}><FileArrowUp size={20} /> Tệp EPUB</button></div>{dialog === "url" ? <><label>URL của một chương</label><input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://..." /><p>Hiện hỗ trợ m.xsw.tw và Piaotia. Crawler sẽ lấy mốc chương này trước.</p><button disabled={busy || !url} onClick={() => void startUrlImport()} className="library-action">{busy ? "Đang nhập…" : "Nhập từ website"}</button></> : <><input ref={fileInput} onChange={(event) => { const file = event.target.files?.[0]; if (file) void importEpub(file); }} accept=".epub,application/epub+zip" type="file" hidden /><p>EPUB được tách chương ngay trên máy của bạn; chỉ văn bản chương mới được gửi vào thư viện riêng tư.</p><button disabled={busy} onClick={() => fileInput.current?.click()} className="library-action">{busy ? "Đang tách & nhập…" : "Chọn tệp EPUB"}</button><p className="library-muted">PDF, MOBI và AZW3 sẽ bổ sung sau: PDF được giữ nguyên tài liệu, còn MOBI/AZW3 cần bộ chuyển đổi an toàn.</p></>}</section></div>}</main>;
}
