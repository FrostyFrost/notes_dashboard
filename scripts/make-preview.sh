#!/usr/bin/env bash
# make-preview.sh — создаёт картинку-предпросмотр первой (или нужной) страницы PDF.
#
# Использование:
#   bash scripts/make-preview.sh <файл.pdf> [page] [dpi]
#
# Пример:
#   bash scripts/make-preview.sh /artifacts/notes-data/attachments/L1005713688.pdf
#
# Результат:
#   attachments/<stem>-<page>.png  (например, L1005713688-1.png)
#   Скрипт печатает готовый сниппет для поля attachment.preview в notes.jsonl:
#
#   "preview": {"path": "attachments/<stem>-<page>.png", "name": "<stem>-<page>.png", "mime": "image/png", "size": <bytes>}
#
# Имя превью: stem PDF (без расширения) + "-<page>.png" — без точки и буквы «p».
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Использование: bash scripts/make-preview.sh <файл.pdf> [page] [dpi]" >&2
  exit 1
fi

PDF="$1"
PAGE="${2:-1}"
DPI="${3:-110}"

if [ ! -f "$PDF" ]; then
  echo "Файл не найден: $PDF" >&2
  exit 1
fi

DIR="$(cd "$(dirname "$PDF")" && pwd)"
STEM="$(basename "$PDF" .pdf)"
OUT="${STEM}-${PAGE}.png"

pdftoppm -png -r "$DPI" -f "$PAGE" -l "$PAGE" "$PDF" "$DIR/$STEM" >/dev/null

if [ ! -f "$DIR/$OUT" ]; then
  # pdftoppm может использовать ноль-паддинг (например, -1.png)
  ALT="$(ls "$DIR/${STEM}"-*.png 2>/dev/null | head -1)"
  if [ -n "$ALT" ] && [ "$ALT" != "$DIR/$OUT" ]; then mv "$ALT" "$DIR/$OUT"; fi
fi

if [ ! -f "$DIR/$OUT" ]; then
  echo "Ошибка: не удалось сгенерировать превью ($OUT)" >&2
  exit 1
fi

SIZE=$(stat -c %s "$DIR/$OUT")
REL="attachments/$OUT"
echo "Готово: $DIR/$OUT  ($SIZE байт)"
echo
echo "Добавьте в notes.jsonl (поле attachment.preview):"
echo "\"preview\": {\"path\": \"$REL\", \"name\": \"$OUT\", \"mime\": \"image/png\", \"size\": $SIZE}"
