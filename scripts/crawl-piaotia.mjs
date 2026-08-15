#!/usr/bin/env node

const INDEX_URL = "https://r.jina.ai/http://www.piaotia.com/html/15/15390/";
const firstChapter = Number(process.argv[2] ?? 3048);
const count = Number(process.argv[3] ?? 3);

if (!Number.isInteger(firstChapter) || !Number.isInteger(count) || count < 1 || count > 20) {
  throw new Error("Cú pháp: node scripts/crawl-piaotia.mjs [chương đầu=3048] [số chương=3]");
}

const index = await readText(INDEX_URL);
const results = [];
for (let number = firstChapter; number < firstChapter + count; number += 1) {
  const url = chapterUrl(index, number);
  const markdown = await readText(`https://r.jina.ai/http://${new URL(url).host}${new URL(url).pathname}`);
  const title = markdown.match(/^Title:\s*(.+)$/m)?.[1]?.trim() ?? `Chương ${number}`;
  const sourceText = clean(markdown.split(/^Markdown Content:\s*$/m)[1] ?? markdown);
  if (sourceText.length < 80) throw new Error(`Chương ${number} không có nội dung đủ dài.`);
  results.push({ number, title, url, characters: sourceText.length, preview: sourceText.slice(0, 100) });
}

console.log(JSON.stringify({ ok: true, count: results.length, chapters: results }, null, 2));

async function readText(url) {
  const response = await fetch(url, { headers: { accept: "text/plain", "user-agent": "TangThuCac/1.0 personal reader" } });
  if (!response.ok) throw new Error(`${url} trả về HTTP ${response.status}.`);
  return response.text();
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
