#!/bin/bash
declare -A OUT
i=0
for q in "excelisfun xlookup" "excelisfun vlookup" "excelisfun filter function" "excelisfun sumifs" "excelisfun iferror" "excelisfun textjoin" "excelisfun eomonth networkdays" "excelisfun pmt" "excelisfun iserror" "khaledshaaban vlookup" "khaledshaaban دالة IF" "khaledshaaban المصفوفات الديناميكية" "khaledshaaban الدوال النصية" "khaledshaaban الدوال المالية" "khaledshaaban الدوال الاحصائية" "khaledshaaban دوال التاريخ والوقت"; do
  curl -sL -m 20 -A "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36" \
    -H "Accept-Language: en-US,en;q=0.9,ar;q=0.8" -b "CONSENT=YES+cb.20220315-07-p0.en+FX+700; SOCS=CAISHAgBEhJnd3NfMjAyMjAzMTQtMF9SQzIaAmVuIAEaBgiA_LyaBg" \
    "https://www.youtube.com/results?search_query=$(python3 -c "import urllib.parse,sys;print(urllib.parse.quote(sys.argv[1]))" "$q")&hl=en" -o "yt_$i.html"
  echo "$i|$q|$(stat -c%s yt_$i.html)"
  i=$((i+1)); sleep 0.7
done
