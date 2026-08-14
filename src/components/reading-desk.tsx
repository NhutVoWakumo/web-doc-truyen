"use client";

import {
  ArrowClockwise,
  ArrowRight,
  BookOpenText,
  CaretDown,
  CheckCircle,
  Compass,
  GearSix,
  List,
  MagnifyingGlass,
  Plus,
  Sparkle,
  X,
} from "@phosphor-icons/react";
import { useState } from "react";

const chapters = [
  { number: 3047, title: "Đến rồi", state: "Đã đọc" },
  { number: 3048, title: "Kẻ địch ngoài Thần Vực", state: "Sẵn sàng" },
  { number: 3049, title: "Sát sinh bắt đầu", state: "Đang dịch" },
  { number: 3050, title: "Luyện Ngục Phong rung chuyển", state: "Trong hàng đợi" },
];

const excerpt = [
  "\u201cHành động săn giết... bắt đầu!\u201d",
  "Mặc Tang phất mạnh tay áo, trong mắt lóe lên hàn ý tàn độc. Đám người bên cạnh hắn đồng thanh đáp lời.",
  "\u201cRõ!\u201d",
  "Trong bí cảnh Nghê Hà Sơn, cuộc tranh đoạt Luyện Ngục Phong đã hoàn toàn leo thang. Càng lúc càng nhiều tu sĩ Trung Thần Vực kéo đến, trong đó không thiếu cường giả Hạ giai Thần Tôn hậu kỳ.",
  "Lư Cuồng cầm Luyện Ngục Phong, ngang nhiên khiêu khích mọi người: \u201cĐến đi. Hôm nay Lão Tử nhất định phải mang Luyện Ngục Phong đi. Kẻ nào dám tranh với ta, đừng trách ta không khách khí!\u201d",
];

export function ReadingDesk() {
  const [showImport, setShowImport] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [fontSize, setFontSize] = useState<"Nhỏ" | "Vừa" | "Lớn">("Vừa");

  function syncNow() {
    setIsSyncing(true);
    window.setTimeout(() => setIsSyncing(false), 900);
  }

  const textSize = fontSize === "Nhỏ" ? "text-[18px]" : fontSize === "Lớn" ? "text-[22px]" : "text-[20px]";

  return (
    <main className="min-h-[100dvh] bg-[var(--paper)]">
      <header className="mx-auto flex h-[68px] max-w-[1440px] items-center justify-between border-b border-[var(--line)] px-5 md:px-10">
        <a className="flex items-center gap-3 text-[var(--ink)] no-underline" href="#reader">
          <span className="grid size-9 place-items-center rounded-xl bg-[var(--night)] text-[var(--jade)]">
            <BookOpenText size={21} weight="duotone" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">Tàng Thư Các</span>
        </a>
        <nav className="hidden items-center gap-7 text-sm text-[var(--muted)] md:flex" aria-label="Điều hướng chính">
          <a className="text-[var(--ink)] no-underline" href="#reader">Đang đọc</a>
          <a className="no-underline hover:text-[var(--ink)]" href="#library">Thư khố</a>
          <a className="no-underline hover:text-[var(--ink)]" href="#sync">Theo dõi</a>
        </nav>
        <div className="flex items-center gap-2">
          <button aria-label="Tìm truyện" className="grid size-9 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--jade-soft)] hover:text-[var(--jade)]"><MagnifyingGlass size={20} /></button>
          <a aria-label="Cài đặt" href="/settings" className="grid size-9 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--jade-soft)] hover:text-[var(--jade)]"><GearSix size={20} /></a>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1440px] lg:grid-cols-[272px_minmax(0,1fr)_288px]">
        <aside id="library" className="hidden min-h-[calc(100dvh-68px)] border-r border-[var(--line)] px-5 py-7 lg:block">
          <div className="mb-7 flex items-center justify-between px-2">
            <p className="text-xs font-semibold tracking-[0.16em] text-[var(--muted)]">THƯ KHỐ CỦA BẠN</p>
            <button onClick={() => setShowImport(true)} className="grid size-8 place-items-center rounded-lg text-[var(--jade)] hover:bg-[var(--jade-soft)]" aria-label="Thêm truyện"><Plus size={19} weight="bold" /></button>
          </div>
          <button className="mb-2 flex w-full items-center gap-3 rounded-xl bg-[var(--jade-soft)] px-3 py-3 text-left text-sm font-medium text-[var(--jade)]">
            <span className="grid size-8 place-items-center rounded-lg bg-[var(--jade)] text-white"><BookOpenText size={17} weight="fill" /></span>
            <span className="min-w-0 flex-1 truncate">Hồng Mông Bá Thể Quyết</span>
          </button>
          <button className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-[var(--muted)] hover:bg-[var(--panel)]">
            <span className="grid size-8 place-items-center rounded-lg bg-[#e7ece8] text-[#586966]"><Compass size={17} /></span>
            <span>Khám phá truyện mới</span>
          </button>
          <div className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-4">
            <p className="text-sm font-semibold">Lịch theo dõi</p>
            <p className="mt-2 text-[13px] leading-5 text-[var(--muted)]">Kiểm tra chương mới lúc 05:00 mỗi ngày.</p>
            <div className="mt-4 flex items-center gap-2 text-xs text-[var(--jade)]"><CheckCircle size={16} weight="fill" /> Lần gần nhất: hôm nay</div>
          </div>
        </aside>

        <section id="reader" className="min-w-0 px-5 pb-14 pt-8 md:px-12 lg:px-16">
          <div className="mx-auto max-w-[720px]">
            <div className="flex items-center justify-between gap-4 text-sm text-[var(--muted)]">
              <button className="flex items-center gap-1.5 hover:text-[var(--jade)]"><List size={18} /> Mục lục</button>
              <span>Hồng Mông Bá Thể Quyết</span>
            </div>
            <div className="mt-12 text-center">
              <p className="text-sm font-medium text-[var(--jade)]">CHƯƠNG 3047</p>
              <h1 className="mt-3 text-4xl font-semibold tracking-tight md:text-5xl">Đến rồi</h1>
              <p className="mt-4 text-sm text-[var(--muted)]">Bản dịch cá nhân · Dịch từ tiếng Trung</p>
            </div>
            <article className={`reader-copy mx-auto mt-12 max-w-[640px] ${textSize} leading-[1.9] text-[var(--ink)]`}>
              {excerpt.map((paragraph) => <p key={paragraph} className="mb-7">{paragraph}</p>)}
            </article>
            <div className="mt-12 flex items-center justify-between border-y border-[var(--line)] py-5">
              <button className="text-sm text-[var(--muted)] hover:text-[var(--jade)]">Chương trước</button>
              <button className="flex items-center gap-2 text-sm font-medium text-[var(--jade)] hover:underline">Chương 3048 <ArrowRight size={17} /></button>
            </div>
          </div>
        </section>

        <aside id="sync" className="border-t border-[var(--line)] px-5 py-7 lg:min-h-[calc(100dvh-68px)] lg:border-l lg:border-t-0">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Hành trình đọc</h2>
            <button onClick={syncNow} disabled={isSyncing} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-[var(--jade)] hover:bg-[var(--jade-soft)] disabled:opacity-60">
              <ArrowClockwise className={isSyncing ? "animate-spin" : ""} size={16} /> {isSyncing ? "Đang kiểm tra" : "Crawl ngay"}
            </button>
          </div>
          <div className="mt-5 rounded-2xl bg-[var(--night)] p-5 text-[#edf5f0]">
            <p className="text-xs font-semibold tracking-[0.13em] text-[#a6c7bd]">HIỆN TẠI</p>
            <p className="mt-3 text-2xl font-semibold">Chương 3047</p>
            <p className="mt-1 text-sm text-[#b6ccc5]">Còn 292 chương từ mốc của bạn.</p>
            <button onClick={() => setShowImport(true)} className="mt-5 flex items-center gap-2 text-sm font-medium text-[#92d6c5] hover:text-white"><Sparkle size={17} weight="fill" /> Dịch trước chương tiếp</button>
          </div>
          <div className="mt-8">
            <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">Danh sách gần đây</h3><CaretDown size={16} className="text-[var(--muted)]" /></div>
            <div className="space-y-1">
              {chapters.map((chapter) => (
                <button key={chapter.number} className={`flex w-full items-center justify-between rounded-xl px-3 py-3 text-left transition ${chapter.number === 3047 ? "bg-[var(--jade-soft)]" : "hover:bg-[var(--panel)]"}`}>
                  <span><span className="mr-2 text-xs text-[var(--muted)]">{chapter.number}</span><span className="text-sm">{chapter.title}</span></span>
                  <span className={`text-[11px] ${chapter.state === "Đang dịch" ? "text-[var(--jade)]" : "text-[var(--muted)]"}`}>{chapter.state}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="mt-7 flex items-center gap-2 rounded-xl border border-[var(--line)] p-3 text-xs leading-5 text-[var(--muted)]"><Sparkle size={18} className="shrink-0 text-[var(--jade)]" /> Thuật ngữ tu tiên được giữ nhất quán theo từng truyện.</div>
          <div className="mt-5 flex items-center gap-3 text-xs text-[var(--muted)]">
            <span>Cỡ chữ</span>
            {(["Nhỏ", "Vừa", "Lớn"] as const).map((size) => <button key={size} onClick={() => setFontSize(size)} className={`rounded-md px-2 py-1 ${fontSize === size ? "bg-[var(--jade-soft)] font-medium text-[var(--jade)]" : "hover:text-[var(--ink)]"}`}>{size}</button>)}
          </div>
        </aside>
      </div>

      {showImport && <ImportDialog onClose={() => setShowImport(false)} />}
    </main>
  );
}

function ImportDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-[#102020]/45 p-5 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Thêm truyện">
      <div className="w-full max-w-[520px] rounded-2xl bg-[var(--panel)] p-6 shadow-[0_24px_70px_rgba(16,32,32,0.24)]">
        <div className="flex items-start justify-between gap-5"><div><h2 className="text-xl font-semibold">Theo dõi từ chương đang đọc</h2><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Dán URL chương cuối cùng bạn đã đọc. App chỉ lấy các chương mới hơn.</p></div><button onClick={onClose} className="grid size-9 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--jade-soft)]" aria-label="Đóng"><X size={20} /></button></div>
        <label className="mt-7 block text-sm font-medium">URL chương</label>
        <input className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 text-sm outline-none placeholder:text-[#97a4a2] focus:border-[var(--jade)] focus:ring-2 focus:ring-[var(--jade-soft)]" defaultValue="https://m.xsw.tw/1713265/255145740.html" />
        <p className="mt-2 text-xs leading-5 text-[var(--muted)]">Nguồn sẽ được kiểm tra trước khi thêm. Bạn có thể chọn crawl ngay hoặc chờ lịch hằng ngày.</p>
        <div className="mt-7 flex justify-end gap-3"><button onClick={onClose} className="rounded-xl px-4 py-2.5 text-sm font-medium text-[var(--muted)] hover:bg-[var(--jade-soft)]">Để sau</button><button onClick={onClose} className="rounded-xl bg-[var(--jade)] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(20,106,97,0.25)] transition active:translate-y-px">Bắt đầu theo dõi</button></div>
      </div>
    </div>
  );
}
