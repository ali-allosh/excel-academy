# المساهمة والتوسعة · Contributing

هذا المستودع **مولَّد جزئيًا عن قصد**. القاعدة الوحيدة التي تُبقيه صادقًا:

> أيّ رقم يراه المتعلّم (إجابة تمرين، تغطية المحاكي، عدد الدوال، تاريخ التحديث) يُشتق من مصدره
> الرسمي ثم يُتحقَّق منه باختبار — لا يُكتب يدويًا.

## 1. ما الذي لا يُحرَّر يدويًا؟

| الملف | مولَّد بواسطة | متى تعيد توليده |
|---|---|---|
| `data/functions/catalog.json` | `python3 tools/seedgen/build_catalog.py` (يقرأ `tools/vendor/probe_ok.html`) | عند تحديث الكتالوج |
| `data/datasets/index.json` | `python3 tools/seedgen/ds.py` | عند إضافة/تعديل بيانات حقيقية |
| `tools/tests/golden.json` | `node tools/tests/mkgolden.mjs` (يتقاطع مع `tools/tests/refcheck.py`) | بعد أيّ تغيير في المحرك أو البيانات |
| `seed/*.json` | `python3 tools/seedgen/build_seed.py` | بعد الكتالوج أو المحتوى |
| `docs/index.html` + `docs/data/*` + `docs/.nojekyll` + `docs/404.html` | `python3 tools/seedgen/build_site.py` | **قبل كل commit يمسّ المحتوى** |
| `docs/app/*` | `npm run build` (Vite) | بعد تعديل `app/src/**` |
| `app/site/app.css` | `node tools/compile_css.mjs` | بعد تعديل `app/tailwind.css` أو أيّ `className` جديد |
| `app/public/*` | `node tools/sync_app_public.mjs` | بعد بناء `docs/` (لتطابق نسخة التطوير) |

المحتوى **المكتوب يدويًا** له مكان واحد فقط: `tools/content/core.py` (الدوال الـ 13 المكتملة)،
و`AR_SUMMARY` في `tools/seedgen/build_catalog.py` (ملخّصات عربية مُراجَعة)،
و`tools/vendor/videos_yt.json` (معرّفات يوتيوب المُوثَّقة).

## 2. القاعدة الذهبية للمحتوى

- **لا تُخترع معرّفات فيديو.** مصدر الحقيقة `tools/vendor/videos_yt.json`؛ ما ليس موثّقًا يسقط إلى
  مشغّل بحث مُوسوم بوضوح، والنص يشرح ذلك للمستخدم.
- **لا تُنشر إجابة لا يحسبها المحرك.** تمرين بلا `require` صحيح أو بقيمة لا ينتجها
  `engine/excelEngine.cjs` على `data/datasets/index.json` يُسقط `npm test` فورًا.
- **لا تُترجَم ترجمة مكسورة.** معجم العربية `tools/seedgen/arlex.py` يترك الجملة الإنجليزية كما هي
  إذا تعذّرت ترجمة نظيفة؛ صفحة إنجليزية نظيفة أفضل من صفحة عربية مشوّهة، والوسم
  `machineTranslated: true` يظهر في الواجهة وفي طابور المراجعة في لوحة التحكم.

## 3. إضافة درس لدالة جديدة

1. حرّر `tools/content/core.py`: `goal` ثنائي اللغة لكل مستوى، `examples[]` بصيغ تعمل على أحد
   الـ 12 مجموعة بيانات، `mistakes[]`، `tips[]`، ثم `exercises[]` بـ `require`.
2. أعد التوليد: `node tools/tests/mkgolden.mjs && python3 tools/seedgen/build_seed.py && python3 tools/seedgen/build_site.py`
3. شغّل البوابة: `bash tools/run_tests.sh` — يجب أن تمرّ 777 فحصًا.
4. لو أضفت صيغة جديدة على المحرك، أضف ذهبيتها في `tools/tests/engine.test.mjs` **قبل** أن تُعلّم بها.

## 4. تشغيل كل شيء محليًا

```bash
npm install --legacy-peer-deps        # workspaces: app/ + backend/
npm run build:all                     # CSS → docs/ → React → app/public
npm run api                           # :4000 يقدّم docs/ و /api معًا (دون قاعدة بيانات)
npm run dev                           # :5173 مع /api مُمرَّر إلى :4000
```

تسجيل الدخول التجريبي: `demo@excel.academy` / `demo1234` (و `admin@excel.academy` للوحة المحتوى).
بدون خادم تمامًا: افتح `docs/index.html` — يعمل من `file://` ومن دون شبكة.

## 5. بوابة الاختبار (وهي نفسها بوابة CI)

```bash
bash tools/run_tests.sh           # الكل
bash tools/run_tests.sh --quick   # البيانات والمحتوى فقط
npm run check                     # docs/index.html غير قديم مقارنةً بمصادره
python3 scripts/package_zip.py    # بناء أرشيف التوزيع والتحقق منه
```

الترتيب مقصود: الكتالوج ← المحرك ← البيانات ← المحتوى ← الموقع ← React ← API؛ لتظهر أول سابقة
وأنت تقرأ السطر الأخير من الخرج.
