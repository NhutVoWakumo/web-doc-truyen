#!/usr/bin/env bash
set -uo pipefail

from_chapter="${1:-3056}"
to_chapter="${2:-3359}"
max_attempts="${MAX_ATTEMPTS:-5}"
log_file="${BACKFILL_LOG:-./piaotia-backfill.log}"

if [[ -z "${CRAWL_BOOK_ID:-}" ]]; then
  echo "Thiếu CRAWL_BOOK_ID." >&2
  exit 2
fi
if (( from_chapter > to_chapter )); then
  echo "Khoảng chương không hợp lệ: ${from_chapter}..${to_chapter}" >&2
  exit 2
fi

echo "[$(date '+%F %T')] Bắt đầu backfill ${from_chapter}..${to_chapter}" | tee -a "$log_file"
for (( chapter=from_chapter; chapter<=to_chapter; chapter++ )); do
  success=0
  for (( attempt=1; attempt<=max_attempts; attempt++ )); do
    echo "[$(date '+%T')] Chương ${chapter} (lần ${attempt}/${max_attempts})" | tee -a "$log_file"
    if npm run crawl:piaotia -- "$chapter" 1 --write >>"$log_file" 2>&1; then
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
