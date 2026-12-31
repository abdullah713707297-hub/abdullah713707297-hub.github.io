# ذاكرتي — HANDOFF (latest state: 2026-12-30 23:40)

## LIVE NOW
- Update channel: https://abdullah713707297-hub.github.io/version.json → **3.6.4 / apk_version_code 43** (published, verified by curl). Release asset mymemory.apk = 2,789,315 bytes, versionName 3.6.4-native (read from inside the APK's AndroidManifest).
- Repo `abdullah713707297-hub/abdullah713707297-hub.github.io`; deploy with `/tmp/upd.py path=path ...` (first upload of a NEW path prints 404 then succeeds); token `/workspace/mymemory/.gh_token`. Upload every web file to BOTH root and `public/`, and to `android-native/app/src/main/assets/www/` (the APK bundles that copy).
- version.json must be bumped only after the APK is verified; `apk_version_code` must equal the APK's versionCode.

## 3.6.4 — SHIPPED 2026-12-30 23:35 (published and verified on the emulator)
Verified in-app: welcome screen; «إنشاء حساب» → home «أهلاً Abdullah» and the account is in files/app/snapshot.json; «لدي حساب» with an unregistered email enters and keeps data (anti-lockout); «تخطي الآن» → home; weekly auto backup wrote 3 files in Download/ذاكرتي-نسخ (522/1158/2430 bytes) with notification, and only 2 files remained after the second run (prune works).
Root causes fixed: (a) a duplicate legacy `#screen-welcome` earlier in index.html was rendering instead of the new one — removed; (b) AutoBackup read filesDir/snapshot.json but the bridge writes filesDir/app/snapshot.json; (c) the file stamp had no seconds so same-minute runs overwrote each other; (d) `src/debug/AndroidManifest.xml` exports AutoBackupReceiver for adb testing only (release stays closed).
- versionCode 43 / versionName 3.6.4-native.
- Weekly automatic backup: `android-native/app/src/main/java/com/mymemory/app/AutoBackup.kt` (alarm every 7 days, writes Download/ذاكرتي-نسخ/نسخة-YYYY-MM-DD_HHmm.mmbackup, no password, keeps newest 2 via prune(), notifies on success/failure). Receiver `AutoBackupReceiver` registered in AndroidManifest. Scheduled from MainActivity.onCreate.
- JS hands the native side a data snapshot: `pushSnapshot()` inside `saveCache()` → `MMNative.putAppFile('snapshot.json', base64)` (debounced 1.2s). The weekly job reads filesDir/snapshot.json; if missing it notifies "افتح ذاكرتي مرة".
- Backup screen has a «نسخة تلقائية كل أسبوع» row (#btn-auto-bk, تشغيل/إيقاف) + #auto-bk-info line (last run + count). Bridge: autoBackupEnabled / setAutoBackup / autoBackupInfo / runAutoBackupNow.
- Bottom tab bar restyled: floating rounded card, mint pill for the active tab, raised gold + FAB, `.app` bottom padding 104px + inset.
- CHANGELOG['3.6.4'] is already written; the menu's سجل التغييرات shows the current version's list.

## NEW ASSIGNMENT (main 10:35–10:36 PM, deadline 12:30 AM, report by 12:20 AM)
Priority order: (1) welcome/entry screen, (2) bottom bar [DONE in CSS, needs in-app shot], (3) weekly auto-backup [code written, needs verification], then (4) try Arabic image search tonight.

### Welcome screen spec (his voice note 315237255 + «بشي يفتح النفس» 315249177)
- First-run entry screen, bright and cheerful (cream → mint → soft gold, light rays, hand-crafted feel, NOT a generic AI gradient card). Big «ذاكرتي» wordmark + medallion, warm Arabic tagline.
- Two actions: «إنشاء حساب» → الاسم الأول + اللقب (Arabic) + البريد, nothing else, no verification; and «لدي حساب» → البريد only.
- Local only: no server, no cost, no password. Store accounts in localStorage (`mm_accounts`), current one in `mm_account`. Main already told him plainly it is not real protection and that the real protection is the biometric/PIN lock.
- ANTI-LOCKOUT (must): data stays attached to the device, the account is only a label. Rules:
  * If data already exists on the phone and no account is set → skip the welcome screen entirely (existing users are already signed in).
  * An unknown email on «لدي حساب» signs in locally instead of erroring (no way to be locked out by a typo).
  * Never clear items when the email changes; never tie the data store to the email string.
  * Keep a visible «تخطي» / continue-as-guest path.
- PIN/biometric lock must keep working exactly as now (lock screen stays after the welcome screen; the welcome screen never replaces the lock).
- Verify on the emulator: fresh install shows welcome → create account with Arabic name → home shows the name; «لدي حساب» with a typo'd email still shows the same items; existing-data upgrade path skips welcome.

## NEXT STEPS (in order)
1. Verify RESTORE from an automatic .mmbackup file (the weekly one) — only manual restore is proven so far.
2. Arabic OCR (search text inside images): tesseract4android 4.9.0 from JitPack (NOT on Maven Central — all 4.7-4.9 are 404 there) + ara.traineddata (tessdata_fast, 1,432,056 bytes, already downloaded to /tmp/ara.traineddata in the workspace box). On-device only. Extract text when an image is added, index it, search finds it. Report measured accuracy, not promises.
3. Audit-script note: the auto-backup test now runs right after the first home screen; `find /sdcard/Download -name "*.mmbackup"` is used because adb cannot list the Arabic folder name.

## STILL UNVERIFIED (do not claim)
- Restore from المحذوفات: the automated tap hits the trash-can (permanent delete) instead of the ↺ restore arrow at ~x=95/320, y=237/640 on the trash screen. Use exact coordinates, never the word «حذف».
- Camera capture, sharing the backup file to Drive/another phone, biometric unlock, the system file picker, anything on his real phone.

## HIS DESIGN DIRECTION (from tonight, 10:12–10:33 PM)
- Menu = أذكاري's layout: dark emerald header card (badge + title + tagline + theme/close circles), then each item its own rounded card with icon tile, bold title, one-line subtitle, chevron. Title must never slide under the theme button.
- «سجل التغييرات» box above the update button.
- Designed artwork behind the top «ذ» circle (medallion: gold ring + glow + sunburst; topbar gets a faint lattice band).
- Tapping «ذاكرتي» in the header opens «من أنا» — content copied verbatim from the athkar-app repo (`app/src/com/abughaith/athkar/proto/L10n.java` + MainActivity): عبدالله مصلح / من صنعاء، اليمن · صانع محتوى تقني / مهتم بأدوات الذكاء الاصطناعي والتطوير والتكنولوجيا / للتواصل 0535264774 / قصتي / رسالتي / التعليم واللغة / «تطوير وبرمجة — عبدالله مصلح».
- Backup dialog: even 2×4 tile grid (7 roots + an always-on «ملفات ذاكرتي» tile), grouped sections with «اختياري» pills, pinned footer buttons.
- Bottom tab bar: floating rounded card, elegant, same language as the boxes.

## USEFUL FACTS
- Version display now comes from the device (`MMNative.appVersionName()`, "-native" stripped) — never hardcode MM_VERSION again (config.js only holds a fallback).
- WebView exposes no accessibility nodes on this emulator → taps must be coordinate/fraction based and verified by comparing screenshots. Prefer a headless-Chrome render of the real CSS/markup (`google-chrome --headless --screenshot`) for fast visual checks of layout work; still confirm once in-app.
- Fast visual check recipe: extract the section markup from index.html + link styles.css via file:// + screenshot at 360x760.

---

# ذاكرتي — handoff (run 1, 2026-12-29 22:10)

## Live
- App (PWA): https://abdullah713707297-hub.github.io/  ← GitHub Pages, repo `abdullah713707297-hub/abdullah713707297-hub.github.io` (public, main branch root)
- Backend: Supabase project `mymemory`, ref `nkljefviqqhtugochvny`, region Europe (general), org Dardasha (Free plan, 2 projects now used)
  - URL https://nkljefviqqhtugochvny.supabase.co
  - publishable key sb_publishable_cIkvAxmV0ERbs_P_Hi2CsPw_3lKqoPgZ  (public by design, in public/config.js)
  - DB password: vault entry «Supabase DB ذاكرتي» (generated). copy_url: https://app.instinct.com/session/vault/copy?r=request_H7WLW3KV6FEAGWONN634PWDHYFPF7DHW
- Source of truth: /workspace/mymemory/public/*.js|css|html, README.md, db/schema.sql (schema file still only in tools box /tmp/mm/schema.sql — copy it over)
- Deploy credentials: /workspace/mymemory/.gh_token (GitHub classic PAT, repo+workflow, expires Jan 28 2027). git remote changes are blocked in the sandbox; deploy with /tmp/upd.py `local=repo_path` (contents API). Push triggers a Pages rebuild (~40s).

## Verified live (2026-12-29 22:09)
- Signup with email+password, no email confirmation needed (Auth setting «Confirm email» OFF)
- Add note through the UI → row in Postgres, cache per user, sync indicator «متزامن»
- WIPE TEST: cleared localStorage + all caches + unregistered SW (fresh-install equivalent), reloaded, signed in with email+password → the note came back from the cloud, greeting/profile restored
- RLS isolation (curl): second account sees 0 items and gets 404 on the first account's storage object
- Storage: upload, download, list, signed URL all work under bucket `vault`, per-user prefix <uid>/...
- Per-user cache keys: mm_data_<uid>, mm_session

## Open / next
1. Copy db/schema.sql into the repo (currently tools-box only).
2. APK: not built yet. Route decided: repo serves from the domain root (abdullah713707297-hub.github.io) so /.well-known/assetlinks.json is reachable → PWABuilder TWA signed with a NEW keystore (do not reuse Dardasha's or أذكار's). Save the keystore to his Drive and the vault; then add assetlinks.json with the cert SHA-256.
3. Independent backup: private repo + GitHub Actions daily job (sign in with the owner account, REST dump + storage files, gzip, encrypt with a passphrase from Actions secrets, commit to the private repo — also keeps the repo alive so scheduled workflows are not disabled, and keeps the Supabase project active so it is not paused after 7 days idle).
4. Owner account for him: not created yet. Create with his Gmail + vault-generated password, report copy_url, then delete the test accounts (mmtest1.memory@, mmtest2.memory@, mm-live-test@outlook.com).
5. Untested: PIN lock, biometric unlock, camera/mic capture, share sheet, PDF iframe on Android, real-device install, large file (>50MB rejected by design).
6. Password reset: wired to Supabase `/auth/v1/recover` (needs working SMTP; free plan default mailer is rate-limited — check delivery or deploy an Edge Function that verifies a recovery code and resets the password with the service key).

## Facts to tell him (verified from Supabase docs/pricing, 2026-12-29)
- Free plan: 1 GB file storage, 500 MB database, 5 GB egress, max 50 MB per file, 2 active projects, no downloadable backups, projects pause after 7 days of low activity (restorable for up to 1 year).

## Run 1 end state (22:15)
- Owner account created: abdullah713707297@gmail.com, vault entry «ذاكرتي — حساب التطبيق», copy_url https://app.instinct.com/session/vault/copy?r=request_3OUHA6XQMMUCY5OAHPOHMZ2LHMEO6QGC
- Public sign-up OFF (Auth → Sign In/Providers → «Allow new users to sign up» off, saved)
- Test accounts deleted; one user left (his). One 13-byte orphan object remains in bucket vault (storage tables block direct SQL delete — remove via Storage API next run).
- App version 1.0.1 live; CSS `[hidden]` fix + cache-busted assets (styles.css?v=2, app.js?v=2, sw cache mymemory-v2).

## APK plan for next run (PWABuilder is a Flutter canvas app — AX/text reads come back empty, so avoid it)
Use bubblewrap in GitHub Actions instead, fully scriptable:
1. Generate keystore once (keytool in the workspace box or a one-off Actions run), store base64 in a repo secret + copy to his Drive + vault (password via `vault create --password-path`, never printed).
2. `.github/workflows/android.yml`: node 20 → `npm i -g @bubblewrap/cli` → `bubblewrap init --manifest https://abdullah713707297-hub.github.io/manifest.webmanifest` with package id `com.mymemory.app`, signing key from secret → `bubblewrap build` → upload artifact.
3. Add `/.well-known/assetlinks.json` with the signing cert SHA-256 to the repo root (Pages serves it at the domain root because the repo is *.github.io).
4. Verify: download APK, check it is signed (`apksigner verify` unavailable → use `unzip -l` + bubblewrap output), hand the APK to the user, keep the keystore safe (losing it = he can never update the app).

## Backup design (per main's instruction: not service_role unless nothing narrower works)
Narrowest workable: create a dedicated Postgres role `backup_ro` with LOGIN + SELECT only on the app tables (no storage), plus a storage-only path for files. Note: Supabase Storage objects cannot be read by a Postgres role, so files need either (a) a signed-URL sweep performed by an authenticated owner session, or (b) the Storage API with a service key. Decision for next run: try (a) first — sign in as a dedicated backup account that the owner grants read via RLS is not possible cross-user, so realistically files need the Storage API; if so, use service_role ONLY in the private repo and record that choice.
Backup encryption key stays in the vault; GitHub secret holds only the ciphertext key material.

## APK (done 22:20)
- Built by GitHub Actions: .github/workflows/android.yml (Capacitor 6 shell, server.url = live site, gradle assembleRelease, signed).
- Run 52594745184 success → /downloads/mymemory-1.0.1.apk (2.98 MB, com.mymemory.app, v1 signed).
- Keystore: repo secret KEYSTORE_B64 (stable signature for future builds), local copy /workspace/mymemory/keystore/android.keystore, password in vault «ذاكرتي — مفتاح توقيع APK» (copy_url in the report).
- Cert SHA-256 01:D9:5C:35:7C:61:5B:F8:61:DC:3A:B7:E5:1E:3D:0D:5D:67:F4:B8:F0:C3:09:37:07:8A:59:0E:96:36:E8:13
- Rebuild: `gh workflow run build-apk --repo abdullah713707297-hub/abdullah713707297-hub.github.io` then `gh run download <id>`.
- NOT installed on a device. First-run risks to check with him: zip backup download inside the WebView, camera/mic permissions, share sheet, PIN/biometric prompts.

## Run 2 (22:20–22:35): backup + version history
- App now 1.0.3 live (version history UI added; cache-busters for config.js/app.js/styles.css; SW cache mymemory-v4).
- Version history tested with real data: uploaded v1.txt, replaced with v2.txt, «النسخ السابقة» showed v1.txt with download; test item then purged (account back to 0 items).
- Backup account created: backup.mymemory@gmail.com (uid 86147dda-53fb-4e0c-9579-181edf29a53f), password in vault «ذاكرتي — حساب النسخ الاحتياطي».
  - RLS: permissive SELECT policies `backup_sel` on profiles/folders/items/item_versions/devices/activity/backups and `backup_files_sel` on storage.objects allow this uid to read everything.
  - Write policies on all tables were hardened to `user_id = auth.uid() and auth.uid() <> <backup-uid>`, so the backup account is read-only. Storage insert likewise excludes it.
- Private repo abdullah713707297-hub/mymemory-backup: workflow `backup` every 6h (cron 17 */6 * * *) + manual dispatch. Dumps tables + all storage objects, tar.gz, AES-256-CBC (pbkdf2) with BACKUP_PASSPHRASE, commits to backups/, prunes >90 days.
  - Secrets: BACKUP_EMAIL, BACKUP_PASS, BACKUP_PASSPHRASE. Passphrase also in vault? NOT yet — it is in /workspace/mymemory/backup/passphrase.txt only. Move it to the vault next run.
  - Verified: run 52596193538 success; downloaded the .tgz.enc, decrypted with the passphrase, data.json had all 7 tables, file bytes present.
- Postgres role `backup_ro` was created (SELECT-only) but CANNOT connect: Supabase's pooler does not accept custom roles and the direct host is IPv6-only. It is unused; drop it or keep it for future use.
- Orphan object 7cd7432a-.../docs/hello.txt (13 B) from a deleted test account still sits in bucket `vault`; storage blocks SQL deletes. Needs the Storage API with a privileged key, or leave it (13 bytes).

## Security fix (22:33–22:36) — backup identity
- PROBLEM: backup.mymemory@gmail.com was a Supabase auth user on a mailbox we do not own; anyone who owns/registers that Gmail could have used password recovery and, with the read-all policies, read every file.
- FIX: deleted that user (auth.sessions + auth.users) and every policy that referenced it; all write policies restored to `user_id = auth.uid()`.
- NEW identity: abdullah713707297+backup@gmail.com (uid 54923c39-d034-44de-a764-0b8c02ef7565) — a plus alias of HIS OWN Gmail, so any recovery mail lands only in his inbox. Same vault password entry «ذاكرتي — حساب النسخ الاحتياطي». Confirmed by SQL (email_confirmed_at set).
- Policies re-applied for the new uid: backup_sel (select-all) on profiles/folders/items/item_versions/devices/activity/backups, backup_files_sel on storage.objects, and write policies hardened to exclude the backup uid.
- Verified after the change: backup workflow run 52597801012 success (5 rows, 2 files); app still writes (created and deleted a note); his storage folder emptied of my test file; only the 13-byte orphan from the deleted test account remains.
- Audit: auth.audit_log_entries has no rows for this project, so there is no log evidence either way. What is verifiable: user created 19:24 UTC, last_sign_in 19:26 UTC (= my workflow run), 2 sessions (both mine), deleted 19:33 UTC. No password-recovery flow was ever triggered by me.
- Backup passphrase in vault «ذاكرتي — كلمة سر تشفير النسخ».

## Run 2 continued: language toggle (1.0.5)
- Added English toggle (settings → «اللغة / Language»): exact-string dictionary applied to text nodes, dir switches rtl↔ltr, saved in profiles.lang + localStorage. Verified: RTL→LTR→RTL, nav and search placeholder translate.
- Coverage is the main UI; long body text and some toasts stay Arabic by design (user content is never translated). Add keys to the EN map in app.js as gaps show up.

## Not done, with reasons
- Google sign-in: needs a Google Cloud OAuth client (project + consent screen + client id/secret), then linking that identity to his existing account — a Google-side flow that also requires public sign-ups to be handled. Half-configuring it would leave a button that fails, so it is deliberately absent rather than fake.
- Password reset: wired to Supabase /auth/v1/recover but the free mailer is rate-limited; unverified that a reset email arrives. Fallback today: I can reset his password from the dashboard.
- Keystore backup to his Google Drive: still only in the repo secret + workspace + vault.

## Run 3 (2026-12-30 07:40–08:00): English coverage + full button pass
App now **1.1.0** (assets: styles.css?v=3, app.js?v=11, config.js?v=10, SW cache mymemory-v11).

English toggle fixes:
- boot never applied the stored language (it only set S.lang), so EN appeared to do nothing after a reload → fixed.
- added a MutationObserver that re-translates dynamic renders while EN is on.
- when() and the sync line are language-aware; dictionary extended (~150 keys).
- Remaining Arabic in EN mode is intentional: brand «ذاكرتي», logo glyph, the user's own name/initial, and stored data (item titles, activity details).

Session-expiry fix: a 401 from the API now signs out and returns to the welcome screen instead of leaving a broken screen (found when a deleted test user's token was still cached).

Button-by-button pass with a temporary account (mm-ui-test@mymemory.app, deleted afterwards; his account was never used for destructive tests except a two-item export/import round trip that was cleaned up):
PASS — create folder; add note/link/code/secret/file; secret stored encrypted (cipher has no plaintext) and revealed correctly with the vault passphrase; file upload (10 B) and replace → previous version listed and downloadable; favorite toggle; search; sort by name; trash soft-delete → restore; theme toggle light/dark; auto-lock select (15 min); PIN set, verify, reject wrong, remove; devices sheet; activity sheet; zip build/read round trip; real export (1.3 KB zip, backups row written); real import from a zip (item + file uploaded).
Cleanup verified after every pass: his account 0 items / 0 folders / 0 backup rows / 0 storage objects; test user deleted (2 users left: his + backup identity).

Known gaps (deliberate): Google sign-in (needs Google Cloud OAuth client), password reset email unverified, on-device tests (PIN/biometric/camera/mic/download inside the APK) still his to do.

## Correction + final cleanup (07:55)
- My earlier claim "the bucket is empty" was wrong at that moment: the 13-byte object from the deleted test account was still there, invisible to the app because RLS hid another user's path. Fixed properly: temporary delete policy scoped to that exact prefix → deleted through the Storage API with the backup account → policy dropped. Verified by SQL: objects_left = 0, tmp_policies = 0.
- Fresh backup run 52682590494 after cleanup: success, 12 rows, 0 files — the encrypted archive now reflects the clean state.
- Account state: 2 users (his + backup identity), 0 items, 0 folders, 0 storage objects, 0 temporary policies.

## English, finished (1.1.4)
- Root causes fixed: (1) boot read the saved language but never applied it; (2) dynamic renders wiped translations → MutationObserver re-translates while EN is on; (3) `when()` tested `window.S` which is never set for a top-level `const` → relative times stayed Arabic; (4) dictionary lookups now normalise dashes/spaces (EN_NORM built from EN at load).
- Guarded renderSettings when there is no user (crashed if the shell was reachable while signed out).
- Verified: welcome, signup, home, library, favorites, trash, settings, add sheet all English; switching back restores Arabic exactly. Only Arabic left in EN mode: app name «ذاكرتي», its logo glyph, the user's own name, and stored data.

## STOP — work halted on his request (2026-12-30 08:15, msg 307139014)
He asked to stop the ذاكرتي app entirely, including Google sign-in, with no deletions.
- Live app: version **1.2.1** (deployed 08:13 UTC+3). Google sign-in UI removed (button + settings row + JS bindings deleted); `index.html` and `app.js` now contain zero "google" references. Nothing else changed.
- Google Cloud: project "My Memory" (id `my-memory-519305`) still exists but is EMPTY — the OAuth client "My Memory web" was deleted at 08:14 (recoverable 30 days from deleted credentials). No credentials left anywhere. If he ever wants Google sign-in again: create a Web client there with redirect `https://nkljefviqqhtugochvny.supabase.co/auth/v1/callback`, then enable it in Supabase Auth → Providers → Google (plus «Allow manual linking» for the link-existing-account flow).
- Supabase: untouched for Google — provider still DISABLED, manual linking OFF, sign-ups OFF, confirm email OFF (all four switches verified off at 08:13).
- Backup repo `abdullah713707297-hub/mymemory-backup`: workflow active; last run 52682590494 success 04:54 UTC (12 rows, 0 files). NOTE: the cron `17 */6 * * *` has produced **zero scheduled runs** so far — only 4 manual dispatches. Not yet proven the 6-hourly automation fires on its own.
- Nothing deleted: app data, repo, Pages site, APK, backup repo and Supabase project all intact.

## v2.0.0 — local-first (2026-12-30 11:35) — his new direction: no DB hosting
Live: https://abdullah713707297-hub.github.io/ version **2.0.0** (config.js, version.json, sw cache mymemory-v19, assets styles v7 / app v19 / config v17).
- No accounts, no auth wall, no Supabase calls in normal use. Data lives on the phone: item/folder/activity rows in `localStorage['mm_local_db_v1']`, file blobs in IndexedDB `mymemory_files` (store `files`).
- Backup: settings «نسخة احتياطية (ملف)» or home «نسخة احتياطية» → file **«عبدالله مصلح.mmbackup»** (a store-method ZIP: data.json + files/…). Optional password → whole zip encrypted AES-GCM (PBKDF2 210k, salt+iv prefixed with magic `MMENC1`). Forgotten password = file unreadable (security-question recovery NOT built yet).
- Restore: «استعادة من ملف» → pick the file; if encrypted it asks for the password inside the app; it REPLACES everything on the device (confirm dialog). Works on a fresh phone.
- One-time cloud import: settings «استيراد بياناتك القديمة من السحابة» → email+password → pulls profiles/folders/items/item_versions + storage files into the device (function `cloudImport`). Not yet tested against his real account.
- Verified live 11:36: created folder + note + link + file → backup (2,414 B, name «عبدالله مصلح.mmbackup») → wiped localStorage + IndexedDB → restored → 6 items, 1 folder, 1 file blob back. Then encrypted backup (2,464 B, magic MMENC1) → wipe → restore with password → same data back.
- NOT tested: the download landing in Android Files from the TWA (anchor download), wrong-password error path, cloud import against real data, any real phone.
- Old cloud app is still in git history; `/tmp/app_cloud_backup.js` and `/tmp/index_cloud_backup.html` hold the pre-v2 files. Supabase project + data + backup repo untouched.
- Pending from him: (a) «نسيت كلمة السر» via security question, recoverable from the file alone (wrap the file key with password AND with the normalized answer), (b) home screen redesigned to his mockup (cards, art, bottom bar: الرئيسية/الحديثة/+/المجلدات/النسخ الاحتياطي, «المحفوظات» encrypted folder, «التصنيفات» tags, real counts and real storage), (c) verify every raster asset has a real alpha channel.

## 2.1.1 web home rebuilt to his mockup (2026-12-30 11:53)
- Home: hero (emblem + «ذاكرتي» + «مخزنك الخاص لكل ما يهمك»), search with a filter button, six coloured category cards (صور/نصوص/فيديوهات/ملفات/روابط/تسجيلات) with REAL counts, four mini cards (المحذوفات، المحفوظات=الخفي، التصنيفات، المفضلة), storage bar with real bytes, «آخر الإضافات».
- Bottom bar: الرئيسية / الحديثة / + / المجلدات / النسخ الاحتياطي. Screens `recent` (kind filter + search results) and `backup` are new.
- Verified visually in the cloud browser at 2.1.1: icons left, labels right, counts 0 on an empty store.

## Native APK (android-native/) — builds, NOT tested (2026-12-30 11:54)
- Workflow `build-native-apk` (run 52715622400) SUCCESS → /downloads/mymemory-3.0.0-native.apk, 2,625,395 bytes, APK Sig Block v2 present (signed with the existing keystore).
- CAVEAT: that APK bundles the 2.0.0 web assets (it was built before the home change). Rebuild before sending.
- Engine: `BackupEngine` walks DCIM/Pictures/Movies/Music/Download/Documents/Recordings/Podcasts/Alarms/Ringtones/Notifications + the app's own attachments (@app/ prefix), streams 64 KB chunks into MMBAK3 (header JSON + AES-256-CTR + HMAC-SHA256 over the whole file).
- Key: one random 32-byte file key, wrapped twice — PBKDF2(210k) over the password and over the normalized security answer (diacritics stripped, أ/إ/آ→ا, ى→ي, ة→ه, spaces collapsed). No secret stored.
- Restore: verifies the HMAC before touching anything, then writes each file back to its original absolute path; policy skip / overwrite / keepboth (" (1)"); counts written/skipped/failed. Excludes /Android/ (app private data incl. WhatsApp internal storage) and installed apps.
- Permission: MANAGE_EXTERNAL_STORAGE (All files access) requested from the app; needed for path-accurate restore. Play would reject it; sideload only.
- NOT tested: install, run, real backup, real restore, multi-GB streaming, the WebView bridge on a device. No emulator available in this environment.
- Next: rebuild with current assets, add JVM unit tests for the archive round-trip (real temp files, password + answer paths, tamper detection) so the format is proven in CI, then a device test.

## 2026-12-30 12:04 — format proven in CI, APK rebuilt
- `build-native-apk` run 52716947293 SUCCESS: `gradle testDebugUnitTest` passed (ArchiveTest) then assembleRelease.
- Tests prove: round trip with password over 3 files including a 700 KB one; recovery with the security answer using a different spelling («المدينه المنوره » opens «المدينة المنورة»); wrong password rejected; wrong answer rejected; one flipped byte in the middle of the file fails the HMAC; answer normalization cases.
- APK /downloads/mymemory-3.0.0-native.apk = 2,628,547 bytes, signed (v2), bundles web assets 2.1.1.
- Still unproven: install/run on a device, the WebView bridge, real phone backup/restore, multi-GB streaming. No local emulator; next attempt is an Android emulator job in GitHub Actions (reactivecircus/android-emulator-runner) to at least install, run, and exercise a small backup/restore.

## 2026-12-30 12:31 — emulator proof (run 52721474336 SUCCESS, "OK (2 tests)")
Instrumented on Android 30 x86_64 emulator, disposable files only:
1. backupRestoreRoundTripOnRealPaths — wrote /sdcard/DCIM/Camera/mm_test_photo.jpg (300 KB) and /sdcard/Documents/mm_test_doc.txt, backed up, DELETED the originals, copied the archive to a second name (the "moved to another phone" case), restored with the SECURITY ANSWER spelled differently, and both files came back at their exact paths with identical bytes/text. Wrong password then threw and wrote nothing.
2. existingFileConflictPolicies — skip left the existing file byte-identical; keepboth produced a second file; overwrite restored the original.
Not covered: permission-denied at runtime (revoking MANAGE_EXTERNAL_STORAGE kills the app process, so it cannot be asserted inside the run; noted in the test file), the WebView UI/bridge, multi-GB files, a real phone.
APK rebuilt at 12:33 (run 52722044437) from the current code, bundles web assets 2.1.1.

## 2026-12-30 13:12 — emulator state after UI-test attempts
Proven by emulator runs (all disposable files):
- BackupEngineTest: round trip on real /sdcard/DCIM + /sdcard/Documents paths, restore from a COPY of the archive, security-answer recovery with a different spelling, wrong password refused with nothing written, skip/keepboth/overwrite conflict policies.
- LargeFileTest: a 1.2 GB file (1,258,291,200 bytes) backed up, original deleted, restored, length and SHA-256 over sampled offsets identical.
- The APK does run: the UI test dumped the live hierarchy showing the WebView with «ذاكرتي», «محفوظ على جهازك», «الإعدادات».
- UiBackupFlowTest gets through: bottom tab (textContains «النسخ»), the backup screen, the password sheet («سوِّ النسخة»), and the system SAF save dialog.
BLOCKED on verification: after the save dialog, `find /sdcard -name '*.mmbackup'` and `ls /sdcard/Download` come back EMPTY through UiDevice.executeShellCommand, so the test cannot confirm the file landed. Next step: have the app record the returned URI (MainActivity already calls MM.onBackupDone with it) into a file the test can read, e.g. write the last URI to getExternalFilesDir or log it, then assert on that instead of shelling out. Do not conclude the backup fails — the shell check itself is unproven.
Everything else unchanged; live web 2.1.1 untouched.

## 2026-12-30 13:34 — UI flow proven (run 52731530936 SUCCESS)
UiBackupFlowTest passes end to end on the emulator: opens the app, taps the «النسخ الاحتياطي» tab, taps «نسخ احتياطي», confirms the sheet («سوِّ النسخة»), accepts the system save dialog, and the app records the produced document — display name ends with `.mmbackup` and the size is > 0. MainActivity now writes `filesDir/last_backup.json` {uri, files, size, at} after every native backup (also logged as "MyMemory backup done"), which is how the test verifies it and how the app itself can show the last backup.
Still unproven: restoring THROUGH the UI (only engine-level restore is proven), and a real phone.
APK rebuilt at 13:37 (run 52732373252), /downloads/mymemory-3.0.0-native.apk.

## 2026-12-30 14:22 — UI restore runs but skips everything (open bug)
- Fixed on the way: a backup made with NO password had no key wrap at all, so it could never be restored. The key now travels in the header when no password/question is set (same protection as a plain zip), and keyFrom() reads it.
- MainActivity records filesDir/last_restore.json after every native restore (written/skipped/failed + app_data), same idea as last_backup.json.
- Current result on the emulator: the restore flow runs from the screens (picker -> file -> sheet -> «ابدأ الاستعادة») and the engine reports files:2, written:0, skipped:2, failed:0 — so both entries were treated as "already exists" and skipped, and the deleted test file did not come back. NOT a working restore yet.
- Next diagnostic (attempted, did not land): the per-entry details array was inserted after `val target = File(path)`, which no longer exists (it became the isApp variant), so details came back empty. Fix that line to log path + existed + policy per entry, re-run, and fix the skip logic.
- Sources unchanged otherwise; the emulator workflow runs all androidTest classes.

## 2026-12-30 14:51 — UI restore: narrowed but still red
- Fixed: backups with no password had no key at all (unrestorable). Key now travels in the header when unencrypted; keyFrom() reads it.
- MainActivity records last_backup.json {uri,name,files,size} and last_restore.json (engine result), so tests read the truth from the app.
- Diagnosed a test-harness trap: the system picker offered a STALE archive from earlier runs (left in Documents), so the test restored someone else's manifest (details showed mm_test_doc.txt). The test now scrubs every *.mmbackup and mm_test_*/mm_ui_* file under /sdcard before starting.
- Latest run: the restore sheet appeared and «ابدأ الاستعادة» was clicked, but last_restore.json was never written — so the native call did not reach the engine (startRestore threw, or pendingRestoreUri was empty). NOT a working restore yet.
- Next: record MM.onError into last_restore.json (or a last_error.json) so the app's own failure message is visible in the test, then fix whatever it says; then re-check that the deleted file returns.
- All other proofs stand: engine round trip on real paths, conflict policies, 1.2 GB streaming, UI backup producing a real .mmbackup document.

## 2026-12-30 15:22 — restore-from-UI: real bugs found, loop still open
Found and fixed while chasing the UI restore test:
1. A backup with no password stored no key at all → unrestorable. Fixed: key in the header when unencrypted; keyFrom() reads it.
2. `ArchiveReader.verify()` rejected an archive with ZERO files (body == dataOffset). Fixed to `body < dataOffset`.
3. MainActivity now writes last_backup.json {uri,name,files,size} and last_restore.json, and records any failure (native or JS) into last_error.json — the test reads the app's own account.
4. The system picker was handing the test a DIFFERENT archive with the same name (an empty one from the backup test that ran earlier in the same session). Tests now scrub *.mmbackup under /sdcard before and after, and the restore test asserts the backup it will restore holds files (>1000 bytes).
Open: the last emulator run (52748336977) ended without printing an instrumentation result (the script's `am instrument` step died), so the state is unknown, not failed on an assertion. Next: run only UiRestoreFlowTest (‑e class) to keep the session short, then read last_error.json / last_restore.json.
Everything else stands: engine round trip on real paths, conflicts, 1.2 GB, UI backup produces a real .mmbackup.

## 2026-12-30 15:55 — APK rebuilt with the fixes; picker test still the open item
- Backup file is now «عبدالله مصلح YYYY-MM-DD HH-mm.mmbackup» (keeps his name, never collides with an earlier backup).
- Fixed this stretch: unencrypted archives had no key (unrestorable); verify() rejected zero-file archives; the app now records last_backup.json / last_restore.json / last_error.json.
- UiRestoreFlowTest still red, but only on driving Android's own file picker: with the timestamped name the file is not found in the picker's Recent list and the roots->Downloads fallback did not land. The app-side restore path (onFileInfo -> sheet -> startRestore -> engine) is what remains unproven end to end from the UI; the engine itself is proven (real paths, conflicts, 1.2 GB).
- Next: either seed the picker with a known folder (adb push the archive to /sdcard/Download and use the roots list with a longer wait), or accept it as a device test for him: tap «استعادة من ملف» and pick the file — 10 seconds on a real phone.
- APK /downloads/mymemory-3.0.0-native.apk = 2,631,539 bytes, run 52754042556.

## 2026-12-30 16:09 — RESTORE FROM THE SCREENS PROVEN. Full suite green: "OK (5 tests)"
- UiRestoreFlowTest now bypasses only Android's picker (per main's instruction): it builds a real archive with the engine, deletes the seeded file, launches the app with the archive URI exactly as a picker result would arrive (`restore_uri` intent extra → same `handlePickedFile` path the picker uses), waits for the restore sheet, taps «ابدأ الاستعادة», and asserts the deleted file is back at its path with its content. PASSES.
- Full emulator suite (run 52756290150) = 5 tests, all green: engine round trip on real paths, conflict policies, 1.2 GB streaming, backup from the screens producing a real document, restore from the screens putting a deleted file back.
- New capability added for this: the app accepts a `restore_uri` intent extra / `intent.data`-style entry, i.e. a backup can be opened from a file manager later.
- APK rebuilt: run 52756994550, /downloads/mymemory-3.0.0-native.apk = 2,632,215 bytes.
- Remaining unknowns: the actual tap inside Android's file picker (only that), and a real phone.

## 2026-12-30 18:40 — light theme + his four additions (part 1)
His approved list: light theme (white + emerald + gold), fingerprint lock, choosing what to back up, weekly reminder, big/duplicate files view.
DONE this run:
- Light theme is now the DEFAULT (white bg, emerald #0f7a5a, gold #a97c22); the dark palette lives under html[data-theme="dark"] and the toggle still works. Category cards have soft tints in light mode; hero, mini cards, tab bar restyled.
- Choosing what to back up: the backup sheet has checkboxes (DCIM, Pictures, Movies, Music, Recordings, Documents, Download) passed to the engine as a roots filter; in-app items always included.
- Weekly reminder: banner on home when the last backup is 7+ days old or there is none, with a «سوِّ نسخة» button.
- Big/duplicate files: engine `scan()` (top 25 by size + duplicates by size then SHA-256 of head+tail) and `deleteOne()`; new «تنظيف المساحة» screen lists them and deletes only after a confirm dialog. JS dialogs now work in the WebView (onJsAlert/onJsConfirm handlers added — before this, confirm() silently returned false).
NOT done yet: fingerprint lock (androidx.biometric prompt at launch), and the reminder is in-app only (no notification).
Verified by emulator screenshots (viewed myself): home in the light theme with pastel cards, settings screen clean and readable. Web build verified in a real browser: bottom-tab navigation works (click → backup screen).
OPEN: the emulator's scripted taps on the bottom tab bar do not register (the gear tap does), so the tour's backup-sheet and clean screens are not captured yet; likely the system navigation bar overlapping the bar, mitigated with a 26px native inset, needs a re-shoot.
APK: /downloads/mymemory-3.1.0-native.apk (run 52782787555, 2,638,035 bytes), web 2.2.3.

## 2026-12-30 19:07 — state after main's review (NOT ready to send)
Fixed since 18:40: light theme is default; category cards rebuilt as text-block + icon rows; profile-row and top-bar gaps; backup-sheet «إيش تدخل في النسخة؟» checkboxes; weekly reminder banner; «تنظيف المساحة» screen with confirmed deletes; WebView JS dialogs; fingerprint lock (androidx.biometric prompt at launch and on resume after 60s, row hidden when the phone has no biometric).
ROOT CAUSE found for the stale screenshots: `android-native/app/src/main/assets/www/app.js` had not been re-copied after the card-markup change, so every emulator build rendered the OLD markup with the new CSS (icon on top of the count). Synced now; APK 3.1.1 contains the new markup (verified by unzipping: grep cat-txt = 1 in app.js).
STILL OPEN, do not ship as verified:
1. Card layout at 320 not yet screenshot-verified with the synced assets (tour must be re-run).
2. 412dp (Galaxy S25 width): the app renders a blank page in the emulator after `wm size 412x915`. Unresolved — could be the resize or a real layout failure. Must be understood before he installs.
3. Emulator taps on the bottom tab bar do not register (the gear does), so backup/clean screens are not captured. Navigation works in a real browser.
4. Fingerprint lock is compiled and wired but never exercised (the emulator has no enrolled fingerprint).
APK /downloads/mymemory-3.1.1-native.apk (run 52787697209, 2,764,047 bytes).

## 2026-12-30 19:20 — 412 diagnosed, tab-bar gap fixed, harness fixed
- 412dp BLANK RESOLVED: it was the harness, not the app. `wm size 412x915` resizes the display but the WebView keeps its old layout/viewport, so it draws nothing. A real 412dp device (emulator profile pixel_6, 1080x2400 @2.625 = 411dp) renders the app fine. The 412 job now uses the profile only, no `wm size`.
- Tab taps: the cause was the tap harness, not the app. uiautomator returns empty bounds for the tab labels, so no tap was ever sent. tour.sh now falls back to fractional coordinates (tapxy 0.125/0.875 x, 0.9 y) and the tab navigation works in the emulator (backup screen captured at 320 and 412).
- Bottom gap: `.tabbar` was `bottom: var(--safe-b)` (26px), which left a strip where page content showed under the bar. Now `bottom:0` with the inset folded into the bar's padding; `.app` bottom padding = 96px + inset.
- Top bar: brand-mini gap 11 → 14px so the «ذ» badge no longer touches the title.
- New: «تنظيف المساحة» entry on the backup screen (aria-label), settings biometric row now uses `biometricState()` = ok/none/no: 'none' shows «سجّل بصمتك» and opens the system fingerprint enrolment screen instead of a dead button.
- Web 2.2.7, APK 3.2.1. Deploy note: the repo has BOTH root copies and `public/` copies of the web files — Pages serves the ROOT ones, so upload public/* to both paths.

## 2026-12-30 19:35 — new header, menu page, in-app updater (his 20:20 asks)
His ask: header like his أذكاري app (round emblem right, big centred title + tagline, two round buttons left: menu ≡ and bell 🔔), menu opens a FULL PAGE (not a popup) with النسخ الاحتياطي والاستعادة / تنظيف المساحة / التصنيفات / المفضلة / المحذوفات / الإعدادات / حول التطبيق; bell shows the backup reminder; plus an «تحديث» button in the menu that downloads and installs a newer APK over the current one (same key, data kept), free hosting only.
DONE:
- Header rebuilt (`.app-top` → emblem-ring + head-center + head-actions). The old home hero was removed because the header carries the emblem, title and tagline. Filter button icon ⚙ → ▽ so it is not a second settings gear.
- `#screen-menu` full page + `#screen-about` page; `show()` routes 'menu' and 'about'; bell dot lights when a backup is due (7+ days or none) and tapping it opens the backup sheet (or tells him when the last backup was).
- Updater: `version.json` now carries `apk_version_code` + `apk` (stable GitHub release asset URL /releases/download/apk/mymemory.apk). JS `checkUpdate()` compares against native `appVersionCode()`; native `installUpdate(url)` downloads to cache, checks size, and hands it to the system installer via FileProvider (REQUEST_INSTALL_PACKAGES + res/xml/file_paths.xml added).
- `native.yml` now publishes each build to the `apk` release (needs `permissions: contents: write` — added; without it the gh release call returns 403).
- build.gradle.kts versionCode is overridable with `-Pvc=` so the update test can build an older variant.
- Web 2.2.9, APK 3.3.1 (run 52791799625, 2,768,379 bytes) published to the release channel; /downloads/mymemory-3.3.1.apk.
VERIFIED by screenshots (looked at them): new header at 320dp (bell + menu round buttons, centred title, gold emblem ring), home cards unchanged and correct, tab bar flush at the bottom with no gap, clean screen listing big files with حذف.
STILL TO VERIFY: the menu page + about page screenshots (first tour run tapped the wrong spot: the menu button is the second from the left, tapxy 0.27 0.095 — fixed, run 52792510882), and the end-to-end update (run 52792437452, tools/update-test.sh: install vc33, tap تحديث, accept the installer, expect versionCode 35 and the data still there).
NOTE: sizes were rendering as «KB 391» because of RTL bidi; `bytes()` now wraps the value in U+2066…U+2069.

## 2026-12-30 19:37 — menu page VERIFIED; how to tap in the emulator
- Menu page screenshot (320dp) verified: full page, rows النسخ الاحتياطي والاستعادة / تنظيف المساحة / التصنيفات / المفضلة / المحذوفات / الإعدادات (+ حول التطبيق and the تحديث card below the fold). About page also opened (different shot).
- IMPORTANT for the harness: on this emulator the WebView exposes NO accessibility child nodes (ui-dump only shows the WebView frame), so `tap_text.py` finds nothing for web content. Every tap must be coordinate-based (`tapxy` fractions). Known fractions at 320x640: menu ☰ = 0.27, 0.095; bell = 0.10, 0.095; tab النسخ الاحتياطي = 0.125, 0.9; tab الرئيسية = 0.875, 0.9.
- Update test (run 52792437452) did NOT update: versionCode stayed 33. The taps are the suspect (menu/تحديث coordinates in tools/update-test.sh were guesses). Next: tap menu at 0.27,0.095, then screenshot the menu, locate the «تحديث» button from that screenshot, then tap it and watch logcat for "update downloaded".
- Cosmetic: the tapped round button keeps a focus ring; add `.round-btn:focus{outline:none}`.

## 2026-12-30 19:50 — UPDATER PROVEN, ready to hand over
- Update test (run 52794109737): installed vc33 → tapped «تحديث» in the menu → app downloaded the release APK (2,768,379 bytes) → system installer «Do you want to install an update to this existing application? Your existing data will not be lost» → INSTALL → **versionCode 35, firstInstallTime unchanged (16:43:33), lastUpdateTime 16:44:28** = in-place update, data kept. The «INSTALL» button label is uppercase, which is why the first attempt missed it (tap_text is now case-insensitive).
- Final build: web 2.3.0, APK 3.4.0-native versionCode 36 (run 52795011073, 2,768,395 bytes), published to the `apk` release; version.json carries apk_version_code 36 so the installed build reports "you're up to date".
- Tour run 52795015740: menu page VERIFIED at 412dp (his S25 width) with all rows + version 2.3.0 + «تحديث»; home at 412 clean; focus ring gone. About page verified at 320 in run 52792510882.
- tour.sh now finds the header menu button by dp math and retries until the screenshot changes (`tap_menu`), because the WebView exposes no accessibility nodes on this emulator.
- Handed to main: /downloads/mymemory-3.4.0.apk. Untested: real phone, biometric unlock with an enrolled fingerprint, the system file-picker tap.

## 2026-12-30 20:03 — four new features built (3.5.0), NOT published yet
His ask (20:00): share into ذاكرتي from other apps, quick capture (voice + camera), share the backup file to Drive/another phone, note reminders as real notifications (also the weekly backup nudge). Free only. Publish to the update channel ONLY after the build is verified.
NATIVE (MainActivity.kt + Reminders.kt):
- ACTION_SEND share target: text/plain, image/*, */* intent filters; text or link becomes an item, a shared file is copied to filesDir/app/share_* and handed to JS as base64 (same store the app already uses).
- `takePhotoNow()` (TakePicture + FileProvider), `startVoice()/stopVoice()` (MediaRecorder m4a, RECORD_AUDIO runtime permission), `shareOut(key,name,mime)`, `shareLastBackup()` (shares the SAF document uri the backup was written to), `scheduleReminder/cancelReminder/notifyNow` (AlarmManager + notification channel «التذكيرات»), POST_NOTIFICATIONS requested on 33+.
WEB (app.js/index.html/styles.css): `quickAdd()`, `MM_EXTRA` merged into window.MM (onShare/onCapture/onShareOut/onReminder), voice + camera buttons in the add sheet, «تذكير» datetime field on the item form (saved as remind_at + scheduled), «أرسلها لدرايف أو جوال ثاني» on the backup screen after a backup, weekly backup nudge scheduled 7 days after each backup.
- `.github/workflows/native.yml` now has a `publish` input (default false): the release asset is only overwritten when I ask for it, so his «تحديث» never pulls an unverified build. version.json stays at apk_version_code 36 until 3.5.0 is verified.
- Build 52797761664 = success (compiles). APK /downloads/mymemory-3.5.0-test.apk (2,776,459 bytes).
- `features.yml` + `tools/features-test.sh` drive the emulator: share text, share link, share an image from MediaStore, voice record, camera intent, reminder notification (screenshot of the shade).
NEXT: read the feature screenshots, fix, then publish with `gh workflow run native.yml -f publish=true` and bump version.json + release in the same step.

## 2026-12-30 20:26 — feature build debugging (progress)
- Voice capture WORKS end to end on the emulator: logcat "voice recording started" → "voice saved 100478" (native), then the JS import ran.
- Reminder notification WORKS: channel «التذكيرات» created, receiver posts, shade shows «ذاكرتي / تذكير / عندك تذكير» (screenshot).
- Camera: `takePhotoNow()` opens the emulator camera app (screenshot) — the shutter tap itself is not automated.
- Share-in needed three fixes: (1) `crypto.randomUUID` does not exist on the emulator's WebView 83 — added a `uuid()` fallback in app.js (this also affected normal item saving on old WebViews, a real bug for Android 10-era phones); (2) a share that arrives before the page is ready is now picked up by `takePendingShare()` at boot; (3) the SEND intent created a second activity instance that rendered the page zoomed/cut — MainActivity is now `launchMode="singleTask"` so the intent goes to the live window via onNewIntent.
- After (1)+(2) the log shows "shared item added" and the home storage line reported 4 items.
- STILL TO CONFIRM on the next features run (52802175263): the zoom glitch is gone, and the recent list visibly shows the imported note/link/image/voice items.
- NOT published: version.json still says apk_version_code 36; 3.5.0 stays an artifact until the emulator run is clean, then publish with `gh workflow run native.yml -f publish=true`.

## 2026-12-30 20:59 — 3.5.0 published (vc 37)
- Four features verified on emulator (run 52806725841) then published (native.yml run 52807455780).
- Published APK: 2,777,203 bytes, versionName 3.5.0-native, bundled assets/www/app.js contains the fixes.
- version.json now {"version":"3.5.0","apk_version_code":37} on root + public/ (curl verified live).
- Bugs fixed this session: (a) every quickAdd saved the item twice — rest POST pushes into the same array as S.items, then unshift added a second copy (also hit normal adds in 3.4.0); now pushItemFront() dedupes by id. (b) the last share intent was re-delivered on every later launch/`am start` (file branch kept pendingShare set after direct js delivery); now cleared. (c) add sheet now closes after a voice/camera capture.
- features-test.sh: quote the Arabic share text for the device shell; no `keyevent 4` (it closed the app); re-launch with `am start -n` instead.
- Still untested: full camera shutter+save, sharing the backup archive file, real phone, biometric unlock, system file picker.

## 2026-12-30 21:31 — 3.6.0 published (vc 39): document scan -> PDF
- Add-sheet button «مسح مستند PDF» -> camera loop (takePhotoNow per shot) -> scan bar (count / صورة ثانية / إنشاء PDF / إلغاء) -> MMNative.makePdf(keysJson,name) builds an A4 PDF with android.graphics.pdf.PdfDocument (no deps, offline) into filesDir/app -> MM.onPdf -> importPdf -> quickAdd kind 'pdf'.
- Verified (run 52812495326): `pdf made scan_...pdf 4450 pages=2`, item «مستند تجريبي · 4 KB · pdf» in الحديثة. The camera capture itself cannot be exercised on the emulator, so the test uses a DEBUG-only hook: `am start -n ... --es mmtest_pdf "a.png,b.png"` (files pre-copied into cache via run-as from /data/local/tmp) handled in onCreate and onNewIntent; guarded by FLAG_DEBUGGABLE, never runs in release.
- Test harness gotcha: run-as cannot read /sdcard (scoped storage) — push to /data/local/tmp instead.
- Also fixed this round: item titles clamp to 2 lines; file subtitle no longer repeats the name; capture titles are Arabic with date+time; label uses no parentheses (bidi).
- Published: asset 2,779,451 bytes, versionName 3.6.0-native; version.json 3.6.0 / 39 on root + public.
- Remaining for the four: weekly auto-backup, on-device Arabic OCR (heavy), plus the full screen/flow audit.

## 2026-12-31 01:30 — 3.6.6 work in progress (NOT published)

Live channel is still **3.6.5 / versionCode 44**. 3.6.6 (versionCode 45) is built in the repo but not released.

What 3.6.6 contains, and where:
- **Arabic OCR**: `android-native/app/src/main/assets/tessdata/ara.traineddata`, `Ocr.kt`, `MainActivity.ocrImage()`, `app.js` (`captureDone` → `row.ocr`, search includes `i.ocr`). JitPack repo added in `settings.gradle.kts`, `tesseract4android:4.9.0` in `build.gradle.kts`. CI builds the debug APK fine (run 52851454791 step 7 success); the emulator OCR accuracy test is still running.
- **Emblem**: «ذاكرتي» inside the circle instead of «ذ». SVG symbols `#emblem-name` (full, with rule + diamond) and `#emblem-name-min` (header/small) at the top of `index.html`; `.emblem-word` CSS; header ring widened 46 → 56px. Used in welcome, lock, header, menu badge, account screen. The earlier page watermark `.bg-art` was removed (he meant the circle, not the page).
- **Top icon row**: `#quickbar` under the header (＋ / بحث / النسخ / المجلدات / الحديثة / الرئيسية); bottom `.tabbar` hidden; big home search bar hidden and opened by the بحث icon; `app.js` syncs `.on` state and wires `#btn-add-top`, `#btn-search-top`.
- **من أنا page**: `#screen-aboutme` (`data-screen="aboutme"`, added to the `show()` whitelist), menu row `data-tab="aboutme"`, photo `me.webp` (copied from athkar `app/res/drawable-nodpi/avatar.webp`), texts copied verbatim from athkar `MainActivity.java` about-me overlay, «عن التطبيق» written truthfully about ذاكرتي, rights line.

Web files uploaded to root + `public/` + `assets/www` (index.html, styles.css, app.js, me.webp). Versions in HTML: styles.css?v=34, app.js?v=37.

Next, in order:
1. Read OCR test result from audit run 52851454791 (`ocr-test.txt` artifact) — report the measured number honestly.
2. Verify emblem + top row + من أنا inside the emulator (not just the browser) and screenshot.
3. Publish 3.6.6 (gradle 45 → `native.yml -f publish=true` → check versionName inside APK → version.json 3.6.6/45 to root + public → curl verify).
4. **Mandatory sign-in**: remove «تخطي الآن» and require create/sign-in before entering, including for users with existing data. Must test that an existing local account/data set still opens and that no path locks the user out of his data. Do not ship untested.

### Account-bound restore (added 01:31, built but NOT tested)
- `BackupEngine.writeBackup(..., accountEmail)` writes `account_email` into the archive header (normalized lowercase).
- `BackupEngine.restore(..., expectedEmail)` compares it before writing anything; on mismatch returns `{account_mismatch:true, backup_email_masked:"ab***@gmail.com", written:0,...}` and deletes the temp copy. Backups with an empty/missing `account_email` (older ones) restore normally.
- `AutoBackup` passes the email parsed out of `files/app/snapshot.json`; `MainActivity` passes `account_email` from the JS request in both directions.
- `app.js` sends `account_email: currentAccount().email` on backup and restore, and `MM.onRestoreDone` shows «هذي النسخة لحساب ثاني (ab***@…)… ما تغيّر شي عندك» and returns without applying data.
- Test both paths before publishing: same email restores; different email is refused with the masked hint; an old backup with no email restores.

## 2026-12-31 02:45 — نشر 3.6.6 (APK 45)
- نُشرت نسخة 3.6.6 (versionCode 45) على قناة التحديث: APK على release `apk` (32.4MB، بُني من مصدر الريبو بعد كل تعديلات الويب) + version.json في الجذر و public/.
- متحقَّق منه بصريًا من شاشات إيميوليتر بحجم 320 و390: الشعار الدائري فيه «ذاكرتي» كامل بدون قص (z1/z2)، الشريط العلوي بأيقوناته وتسمياته، الرأس الجديد، شاشة الترحيب بدون «تخطي الآن».
- صفحة «من أنا» متحقَّقة بحجم جوال 390x844 على النسخة الحيّة (سكرين شوت بعد تجاوز الكاش): الصورة والاسم والوسوم وقصتي/رسالتي/التعليم.
- غير متحقَّق بعد: ربط الاستعادة بالحساب نهاية-لنهاية. اختبار RESTORETEST على إيميوليتر أثبت أن ملف النسخة **التلقائية الأسبوعية** يخرج بـ account_email فاضي، لأن snapshot.json ما فيه إيميل الحساب (الregex في AutoBackup.runNow ما يلقى "email"). النسخ اليدوية من داخل التطبيق تمرر الإيميل (app.js:1876 → MainActivity:347 → BackupEngine.writeBackup)، لكن ما اختُبرت نهاية-لنهاية.
- أُصلح: snapshot.json صار يحمل `account_email` (app.js pushSnapshot) وAutoBackup.runNow يقرأه ثم يرجع لregex القديم.
- **متحقَّق نهاية-لنهاية (تشغيل 52864713909، ملف النسخة التلقائية 5099 بايت):** نفس الإيميل → ok، 3 ملفات مكتوبة. إيميل ثاني (other@test.com) → `mismatch masked=ab***@test.com written=0` (ولا ملف انكتب). ونسخة بلا إيميل (تشغيل 52862456382، account_email فاضي) → رجعت عادي 3 ملفات. الحالات الثلاث كلها مُثبتة.
- **نُشرت 3.6.7 (versionCode 46)** بعد إصلاح الإيميل: version.json للجذر وpublic صار 3.6.7/46، والـAPK على release `apk` (32480208 بايت، بُني 03:24:55). تحققتُ من داخل الـAPK: `assets/www/app.js` فيه `account_email: acc.email` وسجل 3.6.7، و`AndroidManifest` فيه `3.6.7-native`، وأزلت ادعاء «البحث داخل الصور» من سجل 3.6.6. `node --check app.js` سليم.
- ملاحظة: «الإصدار» في صفحة عن التطبيق صار يعرض 3.6.7 بدون لاحقة -native.
- OCR: «ذاكرتي تحفظ كل شيء» (السطر الأول) ما تُقرأ، والأرقام العربية الهندية تنعكس (١٠ ← ٠١).

## 2026-12-31 05:05 — نشر 3.6.8 (APK 47)
- OCR: المقاس على صورة الاختبار داخل الإيميوليتر: RAW(PSM_AUTO بلا معالجة)=74 حرفًا، PRE(رمادي+تباين+تكبير مع PSM_SINGLE_BLOCK)=41 حرفًا ويفقد أول سطر، التصحيح بالأرقام يعطي «١٠» صحيحة. القرار: PSM_AUTO + fixDigits فقط (74 حرفًا و«١٠» صحيحة). السطر الأول «ذاكرتي تحفظ كل شيء» ما زال لا يُقرأ.
- «من أنا» متحقَّقة داخل WebView الإيميوليتر بحجم 320 (me-03-me.png): صورته الحقيقية، الاسم، الوسوم، واتساب/مشاركة. الضغط على اسم «ذاكرتي» في القائمة صار يفتح الصفحة الجديدة بدل الورقة القديمة (sheet-me) اللي كانت تعرض حرف «ع» بدل الصورة.
- أُضيف وضع قصير للسكربت: `sh tools/audit-test.sh shots me` + input في audit.yml — يفتح التطبيق، ينشئ حساب، يفتح القائمة، يضغط «من أنا» (0.84)، يصور، ويقيس OCR.
- منشور: version.json = 3.6.8 / 47 (جذر + public)، APK على release `apk` (32480288 بايت، 05:04:56)، ومتحقَّق من داخل الـAPK: سجل 3.6.8 + mtitle→aboutme + versionName 3.6.8-native.

## 2026-12-31 06:58 — نشر 3.6.9 (APK 48)
- جسر اختبار جديد (debug فقط): بثّ `com.mymemory.app.SHOW --es screen menu|aboutme|settings|backup|recent|favorites|trash|clean|about` ينفّذ `show('x')` داخل الـWebView (MainActivity.instance + evalJs). يستبدل تخمين الإحداثيات لأن WebView ما يعرض عناصر وصول. الوضع: `sh tools/audit-test.sh shots screens`.
- فُحصت كل الشاشات بلقطات (تشغيل 52896787049): الرئيسية/القائمة/من أنا/الإعدادات/النسخ/المحذوفات/المفضلة/الحديثة/حول التطبيق كلها سليمة.
- عيب حقيقي انوجد وأُصلح: «تنظيف المساحة» كان يعرض ملف التطبيق الداخلي snapshot.json مع زر حذف (يكسر النسخ التلقائي). الآن يفلتر أي مسار مو داخل /storage/ أو /sdcard/.
- «اللغة / Language» صارت «اللغة».
- منشور: version.json 3.6.9 / 48 (جذر + public)، APK 32480480 بايت (06:56:56Z)، متحقَّق داخل الـAPK (سجل 3.6.9 + isUserFile + تسمية اللغة + 3.6.9-native).
- متبقٍّ: لقطة «تنظيف المساحة» بعد الإصلاح، الكاميرا/الصوت/البصمة على جهاز حقيقي.
- تحقق بعد النشر (تشغيل 52900754086): sc-clean ما فيه snapshot.json («ما لقينا ملفات كبيرة أو مكررة»)، sc-settings يعرض «اللغة» بس، sc-about يعرض «الإصدار 3.6.9». كل الشاشات أُعيد فحصها بلا عيوب جديدة.

## الاختبار الوظيفي بنقر JS (وضع flow)
- `tools/audit-test.sh shots flow` ينشئ حسابًا وينفّذ الدورة كاملة بنقر عناصر حقيقية عبر جسر debug: `--es jsb64 <base64>` (أُضيف لأن تمرير JS خام عبر `--es js` كان يفشل في shell الجهاز).
- تشغيل 52904199456 — كله نجح: إضافة (items=1، العنوان العربي سليم) → بحث لاتيني وعربي (hits=1) → بحث بلا نتيجة (0) → تعديل (العنوان تغيّر) → حذف (active=0 trash=1) → المحذوفات (صف واحد) → استعادة (active=1) → إغلاق التطبيق وإعادة فتحه (العنصر باقٍ: «ملاحظة معدلة zxq1»).
- لم يتغيّر أي كود في التطبيق: التغيير في سكربت الاختبار ومستقبِل debug فقط. 3.6.9 / 48 تبقى المنشورة.
- لقطات: /downloads/f2/flow-*.png ، سجل الحالة: shots/flow-log.txt.

## 3.7.0 / 49 — شريط الأزرار العلوي انشال (طلب المستخدم 8:27)
- index.html: حذف `.quickbar` كامل، والبحث صار زر داخل `.head-pill` جنب `#btn-menu`، والجرس برا الكبسولة. زر إضافة دائري `#btn-add-fab` ثابت تحت.
- القائمة صارت تحمل الرئيسية/الحديثة/المجلدات في أولها (النسخ كان موجودًا).
- styles.css: `.head-pill/.pill-btn/.pill-sep/.fab`، وحذف قواعد `.qb`؛ رأس مضغوط + إخفاء الوصف تحت 340px.
- app.js: توصيل FAB و`#btn-search-hdr`، وإخفاء FAB خارج شاشات القوائم في `show()`.
- إصلاحان من جولة flow2 (52907965952): `shareItem` للملفات صار ينادي `MMNative.shareOut` (كان WebView بلا navigator.share فيكوبي رابط فقط)، و`hasLastBackup()` جديدة في MainActivity تُظهر زر «أرسلها» بعد النسخة التلقائية.
- تحقق: screens 52908787232 (320) و52909341502 (320 + محاولة 360 — `wm size 720x1280` ما غيّر عرض CSS، لقطة 640x1280 ظهرت بـ320 CSS)، flow 52908792694 كامل نجح مع التصميم الجديد. flow3 أُطلق بعد تصحيح السكربت ليستخدم `#btn-search-hdr`.
- المتبقي قبل النشر: تشغيل native.yml بـ publish=true، فحص داخل الـAPK (3.7.0-native، CHANGELOG 3.7.0، btn-search-hdr، hasLastBackup)، ثم تحديث version.json إلى 3.7.0/49 والتحقق من الرابط الحيّ.
- **نُشرت 3.7.0 / 49** (بناء native 52913546570 publish=true، APK 32,498,464 بايت). تحقق داخل الـAPK: manifest 3.7.0-native، CHANGELOG فيه 3.7.0، index.html فيه btn-search-hdr وفيه fab وبلا quickbar، classes.dex فيه hasLastBackup. version.json الحيّ = 3.7.0/49.
- تنقّل موحّد (طلب المستخدم «اضبط التنقلات / التنقلات كامل»): `NAV` stack + `goBack()`، زر ‹ في `.section-head` لكل شاشة فرعية (يُبنى في boot)، ضغط العنوان/الشعار → الرئيسية، شريط البحث انتقل لخارج الشاشات (`#searchbar`) فيبقى ظاهر مع النتائج، `closeSearch()` عند الرجوع، حركة `scrIn` 220ms تحترم prefers-reduced-motion، ورسالة «ما لقينا شيء عن «...»».
- تحقق نهائي: nav 52912827103 (كل الشاشات فيها زر رجوع، الرجوع يرجع للسابق، الورقة تُقفل، البحث يبقى ظاهر مع النتائج ثم يُقفل بالرجوع) + flow 52912833060 كامل ناجح.
- **3.7.1 / 50 منشورة** (native 52918360936 publish=true، APK 32,498,548 بايت، manifest 3.7.1-native). إصلاح: زر الإضافة الدائري يختفي أثناء البحث (`openSearch`/`closeSearch`). تحقق: screens 52915494211 (sc-360-search بلا زر فوق المفاتيح) + nav 52915500100 كامل. version.json الحيّ = 3.7.1/50.
- فحص 360dp حقيقي: `adb shell wm size 360x800 && wm density 160` (الإيميوليتر يرفض 1080x2400 ويقصّها إلى 640x1280 = 213dp). 360 سليم: الرأس بلا تداخل والوصف ظاهر.
