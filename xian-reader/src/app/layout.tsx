import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tàng Thư Các",
  description: "Không gian đọc và dịch truyện huyền huyễn cá nhân.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="vi" className="h-full">
      <body className="min-h-full">{children}</body>
    </html>
  );
}
