# Tàng Thư Các

Ứng dụng đọc và theo dõi truyện Trung Quốc cho một người dùng. Bản đầu có reader mobile, giao diện thêm truyện từ URL chương, parser cho `m.xsw.tw`, Supabase schema và cron route được bảo vệ.

## Chạy local

```bash
cp .env.example .env.local
npm run dev
```

Điền biến môi trường Supabase và AI trước khi bật chức năng server.

## Supabase

1. Tạo project Supabase.
2. Mở SQL Editor và chạy toàn bộ `supabase/schema.sql`.
3. Trong Authentication, bật Magic Link và đặt redirect URL của Vercel/local.
4. Đặt `ALLOWED_USER_ID` hoặc `ALLOWED_EMAIL` để chỉ tài khoản của bạn vượt qua server guard.

## Bảo mật

- `AI_API_KEY`, `AI_BASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` và `CRON_SECRET` chỉ đặt trong Vercel Environment Variables.
- Không biến server secret thành `NEXT_PUBLIC_*`. Model được chọn trong Settings sau khi app gọi `/models` của provider từ server.
- Cloudflare Worker giữ `AI_API_KEY`, `CRAWL_BRIDGE_SECRET`, `SIGNUP_SECRET` và `VAULT_ENCRYPTION_KEY`. Giữ `ALLOW_SIGNUP=false` mặc định; chỉ bật tạm thời khi thật sự cần tạo account, với `SIGNUP_SECRET` ngẫu nhiên tối thiểu 32 ký tự.
- Không lưu bridge secret hoặc service-role key trong file không được ignore. Nếu một bridge secret từng nằm ngoài secret manager, hãy rotate giá trị đó ở cả Vercel và Cloudflare trước khi tiếp tục dùng.
- Route import yêu cầu Supabase access token và allow-list người dùng.
- Route dịch chỉ nhận `chapterId`; model, provider URL và API key đều cố định ở server.
- Route cron yêu cầu `Authorization: Bearer <CRON_SECRET>`.

## Lịch crawl

`vercel.json` đặt `0 22 * * *` theo UTC, tương đương 05:00 tại Việt Nam (UTC+7). Sau khi deploy, cấu hình scheduler của host gửi `CRON_SECRET` khi gọi cron endpoint.

## Backfill bằng máy local

Lệnh dưới đây tự đọc mục lục Piaotia để lấy chương mới nhất, bỏ qua chương đã có trong DB và retry từng chương lỗi. Chạy lại chính lệnh này bất kỳ lúc nào để tiếp tục phần còn thiếu hoặc lấy các chương mới.

```bash
bash scripts/backfill-piaotia.sh
```

Muốn giới hạn một phạm vi cụ thể thì truyền mốc đầu/cuối, ví dụ `bash scripts/backfill-piaotia.sh 3360 3370`.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
