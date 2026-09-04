import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PwaRegistration } from "@/components/pwa-registration";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tàng Thư Các",
  description: "Không gian đọc và dịch truyện huyền huyễn cá nhân.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className="h-full">
      <body className="min-h-full"><PwaRegistration />{children}</body>
    </html>
  );
}
