#!/usr/bin/env bash
set -uo pipefail

from_chapter="${1:-3048}"
# Không truyền mốc cuối => luôn đọc mục lục hiện tại để lấy chương mới nhất.
# Có thể vẫn truyền mốc cuối khi muốn backfill một phạm vi cố định.
to_chapter="${2:-}"
max_attempts="${MAX_ATTEMPTS:-5}"
log_file="${BACKFILL_LOG:-./piaotia-backfill.log}"
book_id="${CRAWL_BOOK_ID:-$(sed -n 's/^CRAWL_BOOK_ID=//p' .env.local | tail -n 1)}"

if [[ -z "$book_id" ]]; then
  echo "Thiếu CRAWL_BOOK_ID." >&2
  exit 2
fi
if [[ -z "$to_chapter" ]]; then
  to_chapter="$(node -e '
const indexUrl="https://r.jina.ai/http://www.piaotia.com/html/15/15390/";
fetch(indexUrl,{headers:{accept:"text/plain", "user-agent":"TangThuCac/1.0 personal reader"}})
  .then(async response=>{if(!response.ok)throw new Error(`Mục lục Piaotia HTTP ${response.status}`);const text=await response.text();const numbers=[...text.matchAll(/第(\d+)章/g)].map(match=>Number(match[1])).filter(Number.isInteger);if(!numbers.length)throw new Error("Không đọc được số chương từ mục lục Piaotia.");process.stdout.write(String(Math.max(...numbers)))})
  .catch(error=>{console.error(error.message);process.exit(1)})
')" || exit 1
fi
if (( from_chapter > to_chapter )); then
  echo "Khoảng chương không hợp lệ: ${from_chapter}..${to_chapter}" >&2
  exit 2
fi

echo "[$(date '+%F %T')] Bắt đầu backfill ${from_chapter}..${to_chapter}" | tee -a "$log_file"
existing_chapters="$(CRAWL_BOOK_ID="$book_id" node -e '
const fs=require("fs");
const env=Object.fromEntries(fs.readFileSync(".env.local","utf8").split(/\r?\n/).filter(Boolean).map(line=>{const i=line.indexOf("=");return [line.slice(0,i),line.slice(i+1)]}));
const url=env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL; const key=env.SUPABASE_SERVICE_ROLE_KEY;
(async()=>{const r=await fetch(`${url}/rest/v1/chapters?book_id=eq.${process.env.CRAWL_BOOK_ID}&select=chapter_number&order=chapter_number.asc`,{headers:{apikey:key,authorization:`Bearer ${key}`}});if(!r.ok)throw new Error(`Supabase HTTP ${r.status}`);for(const row of await r.json())console.log(row.chapter_number)})().catch(error=>{console.error(error.message);process.exit(1)})
')" || exit 1
for (( chapter=from_chapter; chapter<=to_chapter; chapter++ )); do
  if grep -qx "$chapter" <<<"$existing_chapters"; then
    echo "[$(date '+%T')] Chương ${chapter} đã có, bỏ qua" | tee -a "$log_file"
    continue
  fi
  success=0
  for (( attempt=1; attempt<=max_attempts; attempt++ )); do
    echo "[$(date '+%T')] Chương ${chapter} (lần ${attempt}/${max_attempts})" | tee -a "$log_file"
    if CRAWL_BOOK_ID="$book_id" npm run crawl:piaotia -- "$chapter" 1 --write >>"$log_file" 2>&1; then
      success=1
      break
    fi
    sleep $((attempt * 3))
  done
  if (( ! success )); then
    echo "[$(date '+%F %T')] BỎ QUA chương ${chapter} sau ${max_attempts} lần; chạy lại từ ${chapter} sau." | tee -a "$log_file" >&2
  fi
done
echo "[$(date '+%F %T')] Hoàn tất phạm vi ${from_chapter}..${to_chapter}" | tee -a "$log_file"
