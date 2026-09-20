#!/usr/bin/env node

import { readFileSync } from "node:fs";

const INDEX_URL = "https://r.jina.ai/http://www.piaotia.com/html/15/15390/";
const firstChapter = Number(process.argv[2] ?? 3048);
const count = Number(process.argv[3] ?? 3);
const write = process.argv.includes("--write");
const repairTitles = process.argv.includes("--repair-titles");
// Keep the one-command backfill usable when the book id lives only in
// .env.local (the usual local setup), while allowing an explicit shell value
// to override it.
const bookId = process.env.CRAWL_BOOK_ID || loadEnv().CRAWL_BOOK_ID;

if (!Number.isInteger(firstChapter) || !Number.isInteger(count) || count < 1 || count > 20) {
  throw new Error("Cú pháp: node scripts/crawl-piaotia.mjs [chương đầu=3048] [số chương=3]");
}

const index = await readText(INDEX_URL);
const results = [];
for (let number = firstChapter; number < firstChapter + count; number += 1) {
  const url = chapterUrl(index, number);
  let markdown = await readText(`https://r.jina.ai/http://${new URL(url).host}${new URL(url).pathname}`);
  let title = normalizedChapterTitle(markdown.match(/^Title:\s*(.+)$/m)?.[1] ?? "", number);
  let sourceText = piaotiaBody(markdown.split(/^Markdown Content:\s*$/m)[1] ?? markdown);
  // Jina occasionally returns a perfectly usable body but omits its Title
  // header. Never persist that transient omission as the chapter title.
  if (!hasUsableChapterTitle(title) || sourceText.length < 80) {
    const direct = await readDirectChapter(url);
    if (!hasUsableChapterTitle(title)) title = direct.title;
    if (sourceText.length < 80) sourceText = direct.sourceText;
  }
  if (sourceText.length < 80) throw new Error(`Chương ${number} không có nội dung đủ dài.`);
  results.push({ number, title, url, characters: sourceText.length, preview: sourceText.slice(0, 100) });
  results.at(-1).sourceText = sourceText;
}

if (write) await writeToSupabase(results);
if (repairTitles) await repairTitlesInSupabase(results);
console.log(JSON.stringify({ ok: true, wroteToDatabase: write, repairedTitles: repairTitles, count: results.length, chapters: results.map(({ sourceText, ...chapter }) => chapter) }, null, 2));

async function readText(url) {
  const response = await fetch(url, { headers: { accept: "text/plain", "user-agent": "TangThuCac/1.0 personal reader" } });
  if (!response.ok) throw new Error(`${url} trả về HTTP ${response.status}.`);
  return response.text();
}

async function readDirectChapter(url) {
  const response = await fetch(url, { headers: { accept: "text/html", "user-agent": "TangThuCac/1.0 personal reader" } });
  if (!response.ok) return { sourceText: "", title: "" };
  const html = new TextDecoder("gb18030").decode(await response.arrayBuffer());
  const body = html.match(/<\/table>\s*<br\s*\/?>\s*([\s\S]*?)\s*<\/div>\s*<!--/i)?.[1] ?? "";
  const heading = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "";
  const documentTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  return {
    sourceText: piaotiaBody(body),
    title: normalizedChapterTitle(heading || documentTitle, Number(new URL(url).pathname.match(/\/(\d+)\.html$/)?.[1] ?? 0)),
  };
}

function normalizedChapterTitle(value, expectedNumber) {
  const plain = value.replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
  // The visible chapter title itself may contain commas. PT文学 alone is the
  // removable site suffix, so preserve punctuation before it.
  const match = plain.match(/第\s*(\d+)\s*章\s*(.+?)(?:,PT文学\s*$|$)/);
  if (!match) return `Chương ${expectedNumber} chưa có tiêu đề`;
  return `第${match[1]}章${match[2]?.trim() ? ` ${match[2].trim()}` : ""}`;
}

function hasUsableChapterTitle(value) {
  return /^第\d+章/.test(value);
}

function chapterUrl(index, number) {
  const match = index.match(new RegExp(`\\[第${number}章[^\\]]*\\]\\(([^)]+)\\)`));
  if (!match?.[1]) throw new Error(`Không tìm thấy chương ${number} trong mục lục Piaotia.`);
  const url = new URL(match[1]);
  url.protocol = "https:";
  return url.toString();
}

function clean(value) {
  return value.replace(/\r/g, "").split(/\n{2,}/).map((part) => part.trim()).filter((part) => part && !/^!\[Image \d+: Image\]/.test(part)).join("\n\n");
}

function piaotiaBody(markup) {
  const boundary = /(?:[（(]\s*(?:快捷键|快换键)|(?:^|\n)\s*上一章(?:\s|\||$))/m;
  const index = markup.search(boundary);
  return clean(index >= 0 ? markup.slice(0, index) : markup)
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

async function writeToSupabase(chapters) {
  const env = loadEnv();
  const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !bookId) throw new Error("Ghi DB cần SUPABASE_URL (hoặc NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY và CRAWL_BOOK_ID.");
  const payload = await Promise.all(chapters.map(async (chapter) => ({
    book_id: bookId,
    external_id: new URL(chapter.url).pathname.match(/\/(\d+)\.html$/)?.[1],
    chapter_number: chapter.number,
    title: chapter.title.replace(/^.*?,\s*(第\d+章.*?),PT文学$/, "$1"),
    source_url: chapter.url,
    source_text: chapter.sourceText,
    content_hash: await sha256(chapter.sourceText),
    translation_status: "queued",
  })));
  const response = await fetch(`${url}/rest/v1/chapters?on_conflict=book_id,external_id`, {
    method: "POST",
    headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", Prefer: "resolution=ignore-duplicates" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`Supabase ghi chương thất bại: HTTP ${response.status}.`);
}

async function repairTitlesInSupabase(chapters) {
  const env = loadEnv();
  const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || !bookId) throw new Error("Sửa tiêu đề cần SUPABASE_URL (hoặc NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY và CRAWL_BOOK_ID.");
  for (const chapter of chapters) {
    if (!hasUsableChapterTitle(chapter.title)) throw new Error(`Không có tiêu đề tin cậy cho chương ${chapter.number}; dừng để không ghi placeholder.`);
    const externalId = new URL(chapter.url).pathname.match(/\/(\d+)\.html$/)?.[1];
    const response = await fetch(`${url}/rest/v1/chapters?book_id=eq.${encodeURIComponent(bookId)}&external_id=eq.${encodeURIComponent(externalId)}`, {
      method: "PATCH",
      headers: { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ title: chapter.title }),
    });
    if (!response.ok) throw new Error(`Sửa tiêu đề chương ${chapter.number} thất bại: HTTP ${response.status}.`);
  }
}

function loadEnv() {
  const file = awaitableEnv();
  return { ...file, ...process.env };
}

function awaitableEnv() {
  try {
    const text = readFileSync(".env.local", "utf8");
    return Object.fromEntries(text.split(/\r?\n/).filter(Boolean).map((line) => { const index = line.indexOf("="); return index > 0 ? [line.slice(0, index), line.slice(index + 1)] : [line, ""]; }));
  } catch { return {}; }
}

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
