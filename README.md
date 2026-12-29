# ذاكرتي | My Memory

خزنة سحابية شخصية: ملاحظات، ملفات، صور، فيديو، صوت، روابط، أكواد، وكلمات سر مشفّرة.
كل شيء محفوظ في السحابة، ويرجع بعد حذف التطبيق وإعادة تثبيته.

- التطبيق: https://abdullah713707297-hub.github.io/
- الخادم: Supabase (Postgres + Auth + Storage) مع Row Level Security لكل مستخدم.
- الواجهة في `public/` — بدون أي مكتبات خارجية. الإعدادات في `public/config.js`.

## التشغيل محلياً
```bash
cd public && python3 -m http.server 8080
```

## قاعدة البيانات
`db/schema.sql` يُنفّذ مرة واحدة في Supabase → SQL Editor. ينشئ:
`profiles, folders, items, item_versions, devices, activity, backups` + مشغّلات + سياسات RLS + bucket `vault` بسياسات لكل مستخدم.

## النشر
أي تعديل في `public/` يُرفع إلى المستودع (فرع main) و GitHub Pages يبنيه تلقائياً خلال ~40 ثانية.
لتغيير نسخة الكاش: ارفع `version.json` وبدّل `?v=N` في `index.html` واسم `CACHE` في `sw.js`.

## الحماية
- كلمات السر تُشفّر في المتصفح (AES-GCM + PBKDF2) قبل الرفع؛ الخادم لا يرى النص.
- PIN مخزّن كبصمة PBKDF2 فقط.
- كل جدول عليه RLS بـ `user_id = auth.uid()`؛ ملفات التخزين مقفولة على مسار `<user-id>/`.
