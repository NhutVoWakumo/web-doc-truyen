"use client";

import { BookOpenText, CaretLeft, LockKey, UserCirclePlus } from "@phosphor-icons/react";
import Link from "next/link";
import { FormEvent, useState } from "react";

export function SignupForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secretCode, setSecretCode] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, secretCode }),
      });
      const payload = await response.json() as { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Không thể tạo tài khoản.");
      setNotice("Đã sẵn sàng tài khoản. Bạn có thể đăng nhập ngay.");
      setPassword("");
      setSecretCode("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Không thể tạo tài khoản.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-[100dvh] bg-[var(--paper)] px-5 py-8 md:px-10 md:py-12">
      <div className="mx-auto max-w-xl">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] transition hover:text-[var(--jade)]"><CaretLeft size={18} /> Về đăng nhập</Link>
        <section className="mt-10 rounded-2xl border border-[var(--line)] bg-[var(--panel)] p-7">
          <span className="grid size-11 place-items-center rounded-xl bg-[var(--jade-soft)] text-[var(--jade)]"><BookOpenText size={22} weight="duotone" /></span>
          <h1 className="mt-6 text-3xl font-semibold">Tạo tài khoản đọc</h1>
          <p className="mt-3 text-sm leading-6 text-[var(--muted)]">Đăng ký chỉ hoạt động khi chủ hệ thống chủ động mở tạm thời. Secret code không được lưu trên thiết bị.</p>
          <form className="mt-7" onSubmit={createAccount}>
            <label className="block text-sm font-medium">Email</label>
            <input required value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)]" placeholder="you@example.com" />
            <label className="mt-5 block text-sm font-medium">Mật khẩu</label>
            <input required minLength={10} value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="new-password" className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)]" />
            <label className="mt-5 flex items-center gap-2 text-sm font-medium"><LockKey size={16} /> Secret code</label>
            <input required value={secretCode} onChange={(event) => setSecretCode(event.target.value)} type="password" autoComplete="off" className="mt-2 w-full rounded-xl border border-[var(--line)] bg-transparent px-4 py-3 outline-none focus:border-[var(--jade)]" />
            <button disabled={busy} className="mt-7 flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--jade)] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50"><UserCirclePlus size={18} /> {busy ? "Đang tạo..." : "Tạo tài khoản"}</button>
          </form>
          {notice && <p className="mt-5 rounded-xl bg-[var(--jade-soft)] px-4 py-3 text-sm leading-6 text-[var(--jade)]">{notice}</p>}
        </section>
      </div>
    </main>
  );
}
