import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const shouldWrite = process.argv.includes("--write");
const env = { ...readEnv(), ...process.env };
const url = env.SUPABASE_URL ?? env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
const bookId = env.CRAWL_BOOK_ID;

if (!url || !key || !bookId) throw new Error("Cần NEXT_PUBLIC_SUPABASE_URL (hoặc SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY và CRAWL_BOOK_ID.");

const headers = { apikey: key, authorization: `Bearer ${key}`, "content-type": "application/json" };
const response = await fetch(`${url}/rest/v1/chapters?book_id=eq.${encodeURIComponent(bookId)}&select=id,chapter_number,source_text,translated_text&order=chapter_number.asc&limit=2000`, { headers });
if (!response.ok) throw new Error(`Không đọc được chương: HTTP ${response.status}.`);
const chapters = await response.json();
const affected = chapters.filter((chapter) => trimSourceFooter(chapter.source_text) !== chapter.source_text);

if (shouldWrite) {
  for (const chapter of affected) {
    const sourceText = trimSourceFooter(chapter.source_text);
    const translatedText = trimTranslatedFooter(chapter.translated_text);
    const patch = {
      source_text: sourceText,
      content_hash: createHash("sha256").update(sourceText).digest("hex"),
      ...(translatedText !== chapter.translated_text ? { translated_text: translatedText } : {}),
    };
    const update = await fetch(`${url}/rest/v1/chapters?id=eq.${chapter.id}`, {
      method: "PATCH",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify(patch),
    });
    if (!update.ok) throw new Error(`Không làm sạch chương ${chapter.chapter_number}: HTTP ${update.status}.`);
  }
}

console.log(JSON.stringify({
  mode: shouldWrite ? "write" : "dry-run",
  affected: affected.length,
  chapters: affected.map((chapter) => ({
    chapter: chapter.chapter_number,
    sourceCharsRemoved: chapter.source_text.length - trimSourceFooter(chapter.source_text).length,
    translatedCharsRemoved: (chapter.translated_text?.length ?? 0) - (trimTranslatedFooter(chapter.translated_text)?.length ?? 0),
  })),
}, null, 2));

function trimSourceFooter(value) {
  if (!value) return value;
  const markers = ["锛堝揩鎹烽敭", "（快捷键", "(快捷键"]
    .map((marker) => value.indexOf(marker))
    .filter((index) => index >= 0);
  return markers.length ? value.slice(0, Math.min(...markers)).trim() : value;
}

function trimTranslatedFooter(value) {
  if (!value) return value;
  const markers = ["\n\n(Phím tắt", "\n\n（Phím tắt", "\n(Phím tắt", "\n（Phím tắt"]
    .map((marker) => value.indexOf(marker))
    .filter((index) => index >= 0);
  const withoutNavigation = markers.length ? value.slice(0, Math.min(...markers)).trim() : value;
  return withoutNavigation.replace(/\n+\s*(?:Lỗi chương|Chương (?:có |bị )?lỗi|Báo lỗi chương)[^\n]*$/i, "").trim();
}

function readEnv() {
  try {
    return Object.fromEntries(readFileSync(".env.local", "utf8")
      .split(/\r?\n/)
      .filter((line) => line && !line.startsWith("#"))
      .map((line) => {
        const index = line.indexOf("=");
        return [line.slice(0, index), line.slice(index + 1)];
      }));
  } catch {
    return {};
  }
}
