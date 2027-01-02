/* ذاكرتي | My Memory — client
   Supabase (auth + Postgres + Storage) with per-user RLS. No frameworks, no CDN. */
'use strict';

const CFG = window.MM_CONFIG || {};
const API = (CFG.url || '').replace(/\/$/, '');
const KEY = CFG.key || '';
const VERSION = (function () {
  try {
    const v = window.MMNative && window.MMNative.appVersionName ? window.MMNative.appVersionName() : '';
    if (v) return v;
  } catch (e) { }
  return window.MM_VERSION || '1.0.0';
})();
const MAX_FILE = 2 * 1024 * 1024 * 1024;  // حد الملف الواحد: ٢ جيجا

/* ---------------- tiny helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bytes = (n) => { n = Number(n || 0); let t; if (n < 1024) t = n + ' B'; else if (n < 1048576) t = (n / 1024).toFixed(0) + ' KB'; else if (n < 1073741824) t = (n / 1048576).toFixed(1) + ' MB'; else t = (n / 1073741824).toFixed(2) + ' GB'; return '\u2066' + t + '\u2069'; };
const nowISO = () => new Date().toISOString();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(t._t); t._t = setTimeout(() => { t.hidden = true; }, ms);
}
function progress(pct, text) {
  const p = $('#progress'); if (pct == null) { p.hidden = true; return; }
  p.hidden = false; $('#progress-text').textContent = text || ''; p.querySelector('i').style.width = Math.max(0, Math.min(100, pct)) + '%';
}
function when(iso) {
  if (!iso) return '';
  const d = new Date(iso), diff = (Date.now() - d.getTime()) / 1000;
  const en = (typeof S !== 'undefined' && S.lang === 'en');
  if (diff < 60) return en ? 'just now' : 'قبل لحظات';
  if (diff < 3600) return en ? Math.floor(diff / 60) + ' min ago' : 'قبل ' + Math.floor(diff / 60) + ' دقيقة';
  if (diff < 86400) return en ? Math.floor(diff / 3600) + ' h ago' : 'قبل ' + Math.floor(diff / 3600) + ' ساعة';
  if (diff < 604800) return en ? Math.floor(diff / 86400) + ' d ago' : 'قبل ' + Math.floor(diff / 86400) + ' يوم';
  return d.toLocaleDateString(en ? 'en-GB' : 'ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
}
const KIND_ICON = { note: '📝', link: '🔗', file: '📎', image: '🖼️', video: '🎬', audio: '🎙️', pdf: '📕', doc: '📄', code: '💻', secret: '🔐' };
/* crypto.randomUUID is missing on older WebViews (Chromium < 92), which some phones still ship */
const uuid = () => {
  try { if (window.crypto && typeof crypto.randomUUID === 'function') return uuid(); } catch (e) { }
  const b = new Uint8Array(16);
  (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(b) : b.forEach((_, i) => b[i] = Math.floor(Math.random() * 256));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b).map(x => x.toString(16).padStart(2, '0'));
  return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' + h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
};

const KIND_NAME = { note: 'ملاحظة', link: 'رابط', file: 'ملف', image: 'صورة', video: 'فيديو', audio: 'صوت', pdf: 'PDF', doc: 'مستند', code: 'كود', secret: 'كلمة سر' };

/* ---------------- local store (no server, no accounts) ---------------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { } }
};
const UID = 'local';
const S = {
  user: { id: UID, email: '' },
  profile: null, folders: [], items: [],
  route: 'home', folderId: null, tag: null, kindFilter: null,
  sort: 'new', query: '',
  addKind: null, editKind: null, pendingFile: null, pendingFiles: null, editId: null,
  vaultKey: null, locked: false, lastActive: Date.now(),
  syncedAt: null, online: navigator.onLine, lang: 'ar',
  pendingRestore: null
};
const cacheKey = (uid, what) => 'mm_' + what + '_' + uid;

const DB_KEY_BASE = 'mm_local_db_v1';
/* كل حساب له مساحة بياناته: مفتاح مستقل في localStorage وقاعدة ملفات مستقلة في IndexedDB */
function accountScope() {
  try { const a = currentAccount(); return (a && a.email) ? String(a.email).trim().toLowerCase() : 'guest'; }
  catch (e) { return 'guest'; }
}
const dbKeyFor = (scope) => DB_KEY_BASE + '::' + (scope || accountScope());
let _legacyDbMigrated = false;
/** مرة واحدة فقط: بيانات النسخة القديمة (مفتاح واحد للجهاز) تنتقل لأول حساب حقيقي بدون حذف أي شيء */
function migrateLegacyDb() {
  if (_legacyDbMigrated) return; _legacyDbMigrated = true;
  try {
    if (localStorage.getItem('mm_db_migrated_v1')) return;   /* الترحيل صار مرة وحدة بس */
    const legacy = localStorage.getItem(DB_KEY_BASE);
    const list = (accountsList() || []).filter(a => a && !a.guest && a.email);
    if (legacy == null) { localStorage.setItem('mm_db_migrated_v1', '1'); return; }
    /* ننسخ البيانات لكل حساب موجود وقت الترقية — عشان ما أحد يفقد بياناته مهما كان الحساب النشط.
       أي حساب يُنشأ بعد الترقية يبدأ فاضي. المفتاح القديم يبقى كما هو (شبكة أمان). */
    if (list.length) {
      list.forEach(a => {
        const k = dbKeyFor(String(a.email).trim().toLowerCase());
        if (localStorage.getItem(k) == null) localStorage.setItem(k, legacy);
      });
    } else {
      const k = dbKeyFor('guest');
      if (localStorage.getItem(k) == null) localStorage.setItem(k, legacy);
    }
    localStorage.setItem('mm_db_migrated_v1', '1');
  } catch (e) { }
}
const DB = {
  d: null,
  reset() { this.d = null; },
  load() {
    if (this.d) return this.d;
    migrateLegacyDb();
    try { this.d = JSON.parse(localStorage.getItem(dbKeyFor()) || 'null'); } catch (e) { this.d = null; }
    if (!this.d || typeof this.d !== 'object') this.d = {};
    if (!this.d.profile) this.d.profile = { id: UID, name: 'عبدالله مصلح', theme: 'dark', auto_lock_min: 0, lang: 'ar' };
    ['folders', 'items', 'item_versions', 'activity', 'backups'].forEach(t => { if (!Array.isArray(this.d[t])) this.d[t] = []; });
    return this.d;
  },
  flush() {
    try { localStorage.setItem(dbKeyFor(), JSON.stringify(this.d)); return true; }
    catch (e) { toast('ما قدرنا نحفظ — مساحة الجهاز ممتلئة. سوِّ نسخة احتياطية الحين', 7000); return false; }
  }
};

/* PostgREST-shaped shim so the rest of the app keeps working unchanged */
function parseConds(filters) {
  return String(filters || '').split('&').filter(Boolean).map(s => {
    const i = s.indexOf('='); if (i < 0) return null;
    const k = s.slice(0, i), v = s.slice(i + 1);
    if (k === 'order' || k === 'limit' || k === 'select') return null;
    if (v.startsWith('eq.')) return r => String(r[k]) === decodeURIComponent(v.slice(3));
    if (v === 'is.null') return r => r[k] == null;
    return () => true;
  }).filter(Boolean);
}
async function rest(table, opts) {
  const o = opts || {};
  const method = o.method || 'GET', body = o.body, filters = o.filters || '';
  const d = DB.load(), now = nowISO();
  const conds = parseConds(filters);
  const orderM = String(filters).match(/order=([^&]+)/);
  const limitM = String(filters).match(/limit=(\d+)/);
  const rows = () => (table === 'profiles' ? [d.profile] : (d[table] || []));
  const sortRows = (a) => {
    if (!orderM) return a;
    const parts = orderM[1].split('.'), col = parts[0], dir = parts[1];
    return a.slice().sort((x, y) => {
      const vx = String(x[col] == null ? '' : x[col]), vy = String(y[col] == null ? '' : y[col]);
      const c = vx < vy ? -1 : vx > vy ? 1 : 0;
      return dir === 'desc' ? -c : c;
    });
  };
  if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body];
    const out = list.map(r => {
      if (table === 'profiles') { Object.assign(d.profile, r); return d.profile; }
      const row = Object.assign({}, r);
      row.id = row.id || uuid();
      if (!row.user_id && table !== 'activity' && table !== 'backups' && table !== 'item_versions') row.user_id = UID;
      row.created_at = row.created_at || now;
      (d[table] = d[table] || []).push(row);
      return row;
    });
    DB.flush();
    return out;
  }
  if (method === 'PATCH') {
    const hits = rows().filter(r => conds.every(f => f(r)));
    hits.forEach(r => Object.assign(r, body || {}));
    DB.flush();
    return hits;
  }
  if (method === 'DELETE') {
    if (table === 'profiles') return [];
    d[table] = rows().filter(r => !conds.every(f => f(r)));
    DB.flush();
    return [];
  }
  let out = sortRows(rows().filter(r => conds.every(f => f(r))));
  if (limitM) out = out.slice(0, Number(limitM[1]));
  if (o.single) return out[0] || null;
  return out;
}

/* cloud is used ONLY by the one-time import of data saved before this version */
const CLOUD = { url: (CFG.url || '').replace(/\/$/, ''), key: CFG.key || '', session: null };
async function cloudApi(path, opts) {
  const o = opts || {};
  if (!CLOUD.url || !CLOUD.key) throw new Error('إعدادات السحابة ناقصة في config.js');
  const headers = Object.assign({ apikey: CLOUD.key, 'Content-Type': 'application/json' }, o.headers || {});
  if (o.auth !== false && CLOUD.session) headers.Authorization = 'Bearer ' + CLOUD.session.access_token;
  const res = await fetch(CLOUD.url + path, { method: o.method || 'GET', headers, body: o.body ? JSON.stringify(o.body) : undefined });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error)) || ('HTTP ' + res.status);
    const err = new Error(msg); err.status = res.status; throw err;
  }
  return data;
}
const cloudRest = (table, q) => cloudApi('/rest/v1/' + table + (q ? '?' + q : ''));

async function loadAll() {
  const d = DB.load();
  S.profile = d.profile; S.folders = d.folders; S.items = d.items; S.syncedAt = d.saved_at || null;
  setSync('ok', 'محفوظ على جهازك');
}
function saveCache() {
  const d = DB.load();
  d.profile = S.profile; d.folders = S.folders; d.items = S.items; d.saved_at = nowISO();
  DB.flush(); S.syncedAt = d.saved_at;
  pushSnapshot(d);
}

/** يسلّم نسخة من بيانات التطبيق للمحرك الأصلي، عشان النسخة التلقائية الأسبوعية تقدر تشتغل والتطبيق مسكّر. */
let snapTimer = null;
function pushSnapshot(d) {
  if (!NATIVE) return;
  clearTimeout(snapTimer);
  snapTimer = setTimeout(() => {
    try {
      const acc = currentAccount() || {};
      const appData = JSON.stringify({ account_email: acc.email || '', profile: d.profile, folders: d.folders, items: d.items, item_versions: d.item_versions || [] });
      const b64 = btoa(unescape(encodeURIComponent(appData)));
      window.MMNative.putAppFile('snapshot.json', b64);
    } catch (e) { console.log('snapshot fail ' + e); }
  }, 1200);
}
function syncLabel() {
  const en = (S.lang === 'en');
  return (en ? 'Saved on this phone: ' : 'محفوظ على جهازك: ') + (S.syncedAt ? when(S.syncedAt) : '—');
}
function setSync(state, text) {
  const d = $('#sync-dot'); if (!d) return;
  d.className = 'sync ' + (state === 'ok' ? '' : state);
  const t = $('#sync-text'); if (t) t.textContent = text;
  if (state === 'ok') { const st = $('#st-sync'); if (st) st.textContent = syncLabel(); }
}
async function logActivity(action, detail) {
  try { await rest('activity', { method: 'POST', body: { action, detail: detail || null } }); } catch (e) { }
}
async function ensureToken() { return true; }
async function signOut() { /* no accounts in this version */ }

/* ---------------- navigation ---------------- */
/* ---------- local accounts (no server) ---------- */
const ACCS = 'mm_accounts', ACCCUR = 'mm_account';
function accountsList() { try { return JSON.parse(LS.get(ACCS, '[]')) || []; } catch (e) { return []; } }
function saveAccounts(a) { LS.set(ACCS, JSON.stringify(a)); }
function currentAccount() { try { return JSON.parse(LS.get(ACCCUR, 'null')); } catch (e) { return null; } }
function setCurrentAccount(a) { LS.set(ACCCUR, JSON.stringify(a)); try { DB.reset(); IDB.reset(); } catch (e) { } }
/** فيه بيانات محفوظة من قبل؟ لو نعم، ما نعرض شاشة الترحيب أبداً. */
function hasLocalData() {
  try {
    const d = DB.load();
    if (!d) return false;
    if (Array.isArray(d.items) && d.items.length) return true;
    if (Array.isArray(d.folders) && d.folders.length) return true;
    return false;
  } catch (e) { return false; }
}
function applyAccountName(acc) {
  if (!acc || acc.guest) return;
  const full = [acc.first, acc.last].filter(Boolean).join(' ').trim();
  if (!full) return;
  S.profile.name = full;
  saveCache();
}
function createLocalAccount(first, last, email) {
  const acc = { first: (first || '').trim(), last: (last || '').trim(), email: (email || '').trim().toLowerCase(), at: nowISO() };
  const list = accountsList().filter(a => a.email !== acc.email);
  list.push(acc); saveAccounts(list); setCurrentAccount(acc);
  loadAll();                 /* نحمّل مساحة الحساب الجديد (فاضية) قبل أي حفظ، عشان ما تنتقل بيانات الحساب السابق */
  applyAccountName(acc);
  return acc;
}
/** «لدي حساب»: لو البريد مو مسجّل، ننشئه محلياً بدل ما نمنعه — ما أحد ينقفل عن بياناته. */
function signInLocal(email) {
  const e = (email || '').trim().toLowerCase();
  const found = accountsList().find(a => a.email === e);
  if (found) { setCurrentAccount(found); loadAll(); applyAccountName(found); return found; }
  return createLocalAccount(e.split('@')[0], '', e);
}
function skipWelcome() {
  const cur = currentAccount();
  if (cur && !cur.guest) return cur;   /* فيه حساب مسجّل: لا نمسحه */
  const acc = { first: '', last: '', email: '', guest: true, at: nowISO() };
  setCurrentAccount(acc);
  return acc;
}
/** فتح شاشة الحساب من داخل التطبيق (تعديل الاسم أو تبديل الحساب) — البيانات والقفل ما ينلمسون. */
let accountFromApp = false;
function openAccountScreen() {
  accountFromApp = true;
  const cur = currentAccount();
  if (cur && !cur.guest) {
    const f = document.querySelector('#wc-first'), l = document.querySelector('#wc-last'), e = document.querySelector('#wc-email');
    if (f) f.value = cur.first || ''; if (l) l.value = cur.last || ''; if (e) e.value = cur.email || '';
  }
  const x = document.querySelector('#wc-close'); if (x) x.hidden = false;
  show('welcome');
}
function closeAccountScreen() {
  accountFromApp = false;
  const x = document.querySelector('#wc-close'); if (x) x.hidden = true;
  show('home'); renderHome();
}
function accountLabel() {
  const cur = currentAccount();
  if (!cur || cur.guest) return 'بدون حساب';
  const full = [cur.first, cur.last].filter(Boolean).join(' ').trim();
  return full || cur.email || 'بدون حساب';
}

const NAV = [];
function show(name, noPush) {
  try {
    const HIDE_HEAD = ['settings', 'menu', 'about', 'aboutme', 'backup', 'clean', 'welcome', 'lock', 'add'];
    const hh = document.querySelector('.hm-head'), ht = document.getElementById('hm-tools');
    const hide = HIDE_HEAD.includes(name);
    if (hh) hh.style.display = hide ? 'none' : '';
    if (ht) ht.style.display = hide ? 'none' : '';
  } catch (e) { }
  if (!noPush && S.route && S.route !== name && !['welcome', 'lock'].includes(S.route)) {
    if (NAV[NAV.length - 1] !== S.route) NAV.push(S.route);
    if (NAV.length > 25) NAV.shift();
  }
  $$('section.screen').forEach(s => { s.hidden = s.dataset.screen !== name; });
  const live = document.querySelector('section.screen.tab:not([hidden])');
  if (live) { live.style.animation = 'none'; void live.offsetWidth; live.style.animation = ''; }
  if (name === 'home' && window.__mmMaybeAboutbox) window.__mmMaybeAboutbox();
  if (!['home', 'recent'].includes(name) && S.searchOpen) closeSearch();
  const hdr = document.querySelector('header.app-top');
  if (hdr) hdr.classList.toggle('app-hidden', ['recent', 'add', 'aboutme'].includes(name));
  const dbd = document.getElementById('drawer-backdrop');
  if (dbd) dbd.hidden = name !== 'menu';
  const sbEl = $('.searchbar.home-search');
  if (sbEl) sbEl.classList.toggle('on', name === 'recent' && !!S.searchOpen);
  syncBottomNav();
  const fabEl = document.getElementById('btn-add-fab');
  if (fabEl) fabEl.hidden = !['home', 'recent', 'library', 'favorites', 'trash', 'clean', 'backup'].includes(name);
  const app = $('#app');
  if (['home', 'library', 'favorites', 'trash', 'settings', 'recent', 'backup', 'clean', 'menu', 'about', 'aboutme', 'add'].includes(name)) {
    app.hidden = false;
    $$('.tab').forEach(s => { s.hidden = s.dataset.screen !== name; });
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    S.route = name;
    if (name === 'home') renderHome();
    if (name === 'library') renderLibrary();
    if (name === 'favorites') renderFavorites();
    if (name === 'trash') renderTrash();
    if (name === 'settings') renderSettings();
    if (name === 'recent') renderRecent();
    if (name === 'backup') renderBackupCard();
    if (name === 'clean') renderClean();
    if (name === 'menu') renderMenu();
    if (name === 'about') renderAbout();
  } else {
    app.hidden = true;
  }
  window.scrollTo(0, 0);
  if (S.lang === 'en') setTimeout(() => translateNode(document.body, true), 60);
}
function openSearch() {
  S.searchOpen = true;
  show('home');
  const f0 = document.getElementById('btn-add-fab'); if (f0) f0.hidden = true;
  const sb = $('.searchbar.home-search'); if (sb) sb.classList.add('on');
  const inp = $('#search');
  if (inp) setTimeout(() => { try { inp.focus(); } catch (e) { } }, 90);
}
function closeSearch() {
  S.searchOpen = false; S.query = '';
  const inp = $('#search'); if (inp) inp.value = '';
  const c = $('#btn-clear-search'); if (c) c.hidden = true;
  const sb = $('.searchbar.home-search'); if (sb) sb.classList.remove('on');
  const f1 = document.getElementById('btn-add-fab');
  if (f1) f1.hidden = !['home', 'recent', 'library', 'favorites', 'trash', 'clean', 'backup'].includes(S.route);
}
function openSheet(id) {
  $('#sheet-backdrop').hidden = false;
  const sh = $('#' + id);
  if (sh) { sh.hidden = false; try { sh.scrollTop = 0; } catch (e) { } }
}
function closeSheets() {
  $('#sheet-backdrop').hidden = true;
  $$('.sheet').forEach(s => s.hidden = true);
}

/* ---------------- rendering ---------------- */
function activeItems() { return S.items.filter(i => !i.deleted_at); }
function trashedItems() { return S.items.filter(i => i.deleted_at); }
function folderName(id) { const f = S.folders.find(x => x.id === id); return f ? f.name : 'الكل'; }

function itemRow(it, opts = {}) {
  const row = el('div', 'item');
  row.dataset.id = it.id;
  const sub = it.kind === 'secret' ? (it.secret_hint || 'كلمة سر مشفّرة')
    : it.kind === 'link' ? (it.url || '')
      : it.kind === 'file' || it.kind === 'image' || it.kind === 'video' || it.kind === 'audio' || it.kind === 'pdf' || it.kind === 'doc'
        ? [(it.file_name && it.file_name !== it.title) ? it.file_name : '', it.file_size ? bytes(it.file_size) : ''].filter(Boolean).join(' · ')
        : (it.body || '').slice(0, 70);
  row.innerHTML = `
    <div class="ico">${KIND_ICON[it.kind] || '📄'}</div>
    <div class="meta"><b dir="auto">${esc(it.title || KIND_NAME[it.kind] || 'بدون عنوان')}</b><span>${esc(sub)} · ${when(it.created_at)}</span></div>
    <div class="act">${opts.trash
      ? `<button data-act="restore" title="استعادة">↺</button><button data-act="purge" title="حذف نهائي">🗑</button>`
      : `<button data-act="fav" title="مفضلة">${it.favorite ? '★' : '☆'}</button>`}
    </div>`;
  row.addEventListener('click', (ev) => {
    const act = ev.target.closest('button')?.dataset.act;
    if (act === 'fav') { toggleFav(it); return; }
    if (act === 'restore') { restoreItem(it); return; }
    if (act === 'purge') { purgeItem(it); return; }
    openItem(it);
  });
  return row;
}

const CATS = [
  { kind: 'image', label: 'الصور', ico: '🖼️', cls: 'purple' },
  { kind: 'note', label: 'النصوص', ico: '📝', cls: 'amber' },
  { kind: 'video', label: 'الفيديوهات', ico: '🎬', cls: 'pink' },
  { kind: 'file', label: 'الملفات', ico: '📄', cls: 'blue' },
  { kind: 'link', label: 'الروابط', ico: '🔗', cls: 'teal' },
  { kind: 'audio', label: 'التسجيلات', ico: '🎙️', cls: 'green' }
];

const ICON_PATHS = {
  "bell": "<path d=\"M10.268 21a2 2 0 0 0 3.464 0\" /> <path d=\"M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326\" />",
  "chevron-left": "<path d=\"m15 18-6-6 6-6\" />",
  "ellipsis-vertical": "<circle cx=\"12\" cy=\"12\" r=\"1\" /> <circle cx=\"12\" cy=\"5\" r=\"1\" /> <circle cx=\"12\" cy=\"19\" r=\"1\" />",
  "file-text": "<path d=\"M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z\" /> <path d=\"M14 2v5a1 1 0 0 0 1 1h5\" /> <path d=\"M10 9H8\" /> <path d=\"M16 13H8\" /> <path d=\"M16 17H8\" />",
  "film": "<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" /> <path d=\"M7 3v18\" /> <path d=\"M3 7.5h4\" /> <path d=\"M3 12h18\" /> <path d=\"M3 16.5h4\" /> <path d=\"M17 3v18\" /> <path d=\"M17 7.5h4\" /> <path d=\"M17 16.5h4\" />",
  "folder": "<path d=\"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z\" />",
  "search": "<circle cx=\"11\" cy=\"11\" r=\"8\" /> <path d=\"m21 21-4.3-4.3\" />",
  "menu": "<path d=\"M4 12h16\" /> <path d=\"M4 6h16\" /> <path d=\"M4 18h16\" />",
  "hard-drive": "<path d=\"M10 16h.01\" /> <path d=\"M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z\" /> <path d=\"M21.946 12.013H2.054\" /> <path d=\"M6 16h.01\" />",
  "heart": "<path d=\"M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5\" />",
  "house": "<path d=\"M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8\" /> <path d=\"M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\" />",
  "image": "<rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\" ry=\"2\" /> <circle cx=\"9\" cy=\"9\" r=\"2\" /> <path d=\"m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21\" />",
  "layout-grid": "<rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\" /> <rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\" />",
  "link": "<path d=\"m11 6 1.5-1.5a5 5 0 0 1 8.415 3.51A5 5 0 0 1 19.5 11.5L18 13\" /> <path d=\"m13 18-1.5 1.5a5 5 0 0 1-8.415-3.51A5 5 0 0 1 4.5 12.5L6 11\" /> <path d=\"m9 15 6-6\" />",
  "lock": "<rect width=\"18\" height=\"11\" x=\"3\" y=\"11\" rx=\"2\" ry=\"2\" /> <path d=\"M7 11V7a5 5 0 0 1 10 0v4\" />",
  "mic": "<path d=\"M12 19v3\" /> <path d=\"M19 10v2a7 7 0 0 1-14 0v-2\" /> <rect x=\"9\" y=\"2\" width=\"6\" height=\"13\" rx=\"3\" />",
  "plus": "<path d=\"M5 12h14\" /> <path d=\"M12 5v14\" />",
  "search": "<path d=\"m21 21-4.34-4.34\" /> <circle cx=\"11\" cy=\"11\" r=\"8\" />",
  "settings": "<path d=\"M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915\" /> <circle cx=\"12\" cy=\"12\" r=\"3\" />",
};
function hydrateIcons(root) {
  const scope = root || document;
  scope.querySelectorAll('[data-ic]').forEach(el => {
    if (el.dataset.icDone) return;
    const name = el.dataset.ic;
    const size = Number(el.dataset.icSize || 0) || (el.closest('.bn') ? 20 : el.closest('.mm-ico') ? 20 : 22);
    const svg = ic(name, size);
    if (svg) { el.innerHTML = svg; el.dataset.icDone = '1'; }
  });
}
function ic(name, size) {
  const p = ICON_PATHS[name];
  const s = size || 22;
  if (!p) return '';
  return '<svg class="lu" viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

const HOME_CARDS = [
  { key: 'note', label: 'النصوص', ico: '📝', icon: 'file-text', cls: 'c-teal' },
  { key: 'image', label: 'الصور', ico: '🖼️', icon: 'image', cls: 'c-purple' },
  { key: 'file', label: 'الملفات', ico: '📁', icon: 'folder', cls: 'c-amber' },
  { key: 'video', label: 'الفيديوهات', ico: '🎬', icon: 'film', cls: 'c-pink' },
  { key: 'audio', label: 'التسجيلات', ico: '🎙️', icon: 'mic', cls: 'c-green' },
  { key: 'link', label: 'الروابط', ico: '🔗', icon: 'link', cls: 'c-blue' },
  { key: 'fav', label: 'المفضلة', ico: '💗', icon: 'heart', cls: 'c-rose' },
  { key: 'secret', label: 'المحفوظات المشفرة', ico: '🔐', icon: 'lock', cls: 'c-violet' }
];
/* ===== 3.7.7: ترتيب البطاقات بالسحب + عدادات متدحرجة + نوابض ===== */
const MM_REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
const LAST_COUNTS = {};
function catOrder() {
  try { const o = JSON.parse(LS.get('mm_cat_order', 'null') || 'null'); return Array.isArray(o) ? o : null; } catch (e) { return null; }
}
/* ترتيب الموك أب: الصور، الملفات، النصوص، الفيديوهات، التسجيلات، الروابط */
const HOME_ORDER = ['image', 'file', 'note', 'video', 'audio', 'link', 'fav', 'secret'];
function defaultCards() {
  const map = {}; HOME_CARDS.forEach(c => map[c.key] = c);
  return HOME_ORDER.filter(k => map[k]).map(k => map[k]);
}
function orderedCards() {
  const o = catOrder();
  if (!o) return defaultCards();
  const map = {}; HOME_CARDS.forEach(c => map[c.key] = c);
  const out = o.filter(k => map[k]).map(k => map[k]);
  HOME_CARDS.forEach(c => { if (!out.includes(c)) out.push(c); });
  return out;
}
function animCount(node, to, suffix) {
  if (!node) return;
  const from = Number(node.dataset.v || 0);
  node.dataset.v = to;
  const txt = v => v + suffix;
  if (MM_REDUCE || from === to || !window.requestAnimationFrame) { node.textContent = txt(to); return; }
  const t0 = performance.now(), dur = 360;
  const step = now => {
    const k = Math.min(1, (now - t0) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    node.textContent = txt(Math.round(from + (to - from) * e));
    if (k < 1) window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);
}
const DRAG = { card: null, grid: null, sx: 0, sy: 0, moved: false };
function dragFinish() {
  const c = DRAG.card, grid = DRAG.grid, moved = DRAG.moved;
  DRAG.card = null; DRAG.grid = null; DRAG.moved = false;
  if (!c) return;
  c.classList.remove('dragging');
  c.style.transform = '';
  if (moved && grid) {
    c.dataset.dragged = '1';
    const order = Array.prototype.map.call(grid.children, x => x.dataset.key).filter(Boolean);
    LS.set('mm_cat_order', order);
    setTimeout(() => { delete c.dataset.dragged; }, 500);
    toast('انحفظ الترتيب');
  }
}
function initCardDrag(grid) {
  if (!initCardDrag._bound) {
    window.addEventListener('pointerup', dragFinish);
    window.addEventListener('pointercancel', dragFinish);
    initCardDrag._bound = true;
  }
  grid.querySelectorAll('.hcard').forEach(card => {
    card.addEventListener('pointerdown', e => {
      if (e.button && e.button !== 0) return;
      DRAG.card = card; DRAG.grid = grid; DRAG.sx = e.clientX; DRAG.sy = e.clientY; DRAG.moved = false;
    });
    card.addEventListener('pointermove', e => {
      if (DRAG.card !== card) return;
      const dx = e.clientX - DRAG.sx, dy = e.clientY - DRAG.sy;
      if (!DRAG.moved) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy)) return; /* سحب أفقي فقط حتى يبقى التمرير شغال */
        DRAG.moved = true; card.classList.add('dragging');
      }
      card.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      /* البطاقة المسحوبة تغطي النقطة، فنقرأ كل العناصر تحتها ونأخذ أول بطاقة غيرها */
      const stack = document.elementsFromPoint ? document.elementsFromPoint(e.clientX, e.clientY) : [];
      let other = null;
      for (let i = 0; i < stack.length; i++) {
        const h = stack[i].closest ? stack[i].closest('.hcard') : null;
        if (h && h !== card && h.parentElement === grid) { other = h; break; }
      }
      if (other) {
        const kids = Array.prototype.slice.call(grid.children);
        if (kids.indexOf(other) < kids.indexOf(card)) grid.insertBefore(card, other);
        else grid.insertBefore(card, other.nextSibling);
      }
    });
  });
}
function resetCardOrder() { LS.set('mm_cat_order', null); renderHome(); toast('رجعت البطاقات لترتيبها الأصلي'); }
function syncBottomNav() {
  document.querySelectorAll('.bnav .bn').forEach(b => {
    const t = b.dataset.tab;
    const on = (t === S.route) || (t === 'recent' && S.route === 'recent' && S.kindFilter !== 'secret') ||
      (b.dataset.vault && S.route === 'recent' && S.kindFilter === 'secret');
    b.classList.toggle('on', !!on);
  });
}
function greetText() {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'صباح الخير';
  if (h >= 12 && h < 17) return 'طاب يومك';
  return 'مساء الخير';
}
/* ===== مربع الأدعية والاستغفار: يتغيّر تلقائيًا ===== */
const DUAS = [
  '۞ أَسْـتَغْفِرُ اللَّهَ الْعَظِيْمَ وَأَتُـوْبُ إِلَيْهِ ۞',
  '۞ سُبْحَـانَ اللهِ وَبِحَمْدِهِ ٭ سُبْحَـانَ اللهِ الْعَظِيْمِ ۞',
  '۞ لَا إِلَهَ إِلَّا اللهُ وَحْدَهُ لَا شَرِيْكَ لَهُ ٭ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ وَهُوَ عَلَىٰ كُلِّ شَيْءٍ قَدِيْرٌ ۞',
  '۞ اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَىٰ نَبِيِّنَا مُحَمَّدٍ ۞',
  '۞ لَا حَـوْلَ وَلَا قُـوَّةَ إِلَّا بِاللهِ ۞',
  '۞ سُبْحَانَ اللهِ ٭ وَالْحَمْدُ لِلهِ ٭ وَلَا إِلَهَ إِلَّا اللهُ ٭ وَاللهُ أَكْبَرُ ۞',
  '۞ حَسْبِيَ اللهُ وَنِعْمَ الْوَكِيْلُ ۞',
  '۞ اللَّهُمَّ إِنِّي أَسْأَلُكَ الْعَافِيَةَ فِي الدُّنْيَا وَالْآخِرَةِ ۞',
  '۞ رَبِّ اغْفِرْ لِي وَتُبْ عَلَيَّ ٭ إِنَّكَ أَنْتَ التَّوَّابُ الرَّحِيْمُ ۞',
  '۞ اللَّهُمَّ إِنِّي أَسْأَلُكَ الْجَنَّةَ وَأَعُوْذُ بِكَ مِنَ النَّارِ ۞',
  '۞ أَعُوْذُ بِكَلِمَاتِ اللهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ ۞',
  '۞ اللَّهُمَّ اغْفِرْ لِي وَلِوَالِدَيَّ وَارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيْرًا ۞',
  '۞ اللَّهُمَّ إِنِّي أَسْأَلُكَ الْهُدَىٰ وَالتُّقَىٰ وَالْعَفَافَ وَالْغِنَىٰ ۞',
  '۞ يَا حَيُّ يَا قَيُّوْمُ ٭ بِرَحْمَتِكَ أَسْتَغِيْثُ ۞',
  '۞ اللَّهُمَّ أَعِنِّي عَلَىٰ ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ ۞'
];
let duaIdx = -1, duaTimer = null;
function rotateDua() {
  const t = document.getElementById('dua-text'); if (!t) return;
  duaIdx = (duaIdx + 1) % DUAS.length;
  t.style.opacity = '0';
  setTimeout(() => {
    const s = DUAS[duaIdx], inner = s.replace(/^\u06DE\s*/, '').replace(/\s*\u06DE$/, '');
    t.innerHTML = '<span class="dq">\u06DE</span> ' + esc(inner) + ' <span class="dq">\u06DE</span>';
    t.style.opacity = '1';
  }, 260);
}
function startDua() {
  if (duaTimer) return;
  rotateDua();
  duaTimer = setInterval(rotateDua, 12000);
}
function renderHome() {
  const live = activeItems();
  const set0 = (id, v) => { const n = $(id); if (n) n.textContent = v; };
  set0('#hm-hello', greetText());
  const grid = $('#cat-grid');
  const wide = $('#hmx-wide');
  if (wide) wide.innerHTML = '';
  if (grid) {
    grid.innerHTML = '';
    const WIDE = ['fav', 'secret'];
    orderedCards().forEach(c => {
      if (WIDE.includes(c.key)) {
        if (!wide) return;
        const sub = c.key === 'fav' ? 'ما تحبه' : 'محفوظات بقفل';
        const label = c.key === 'secret' ? 'المشفرة' : c.label;
        const wb = el('button', 'hmx-witem',
          `<span class="hc-ico">${ic(c.icon, 22)}</span><span class="hw-txt"><b>${label}</b><small>${sub}</small></span>`);
        wb.onclick = () => {
          if (c.key === 'fav') { show('favorites'); return; }
          S.kindFilter = 'secret'; S.query = ''; show('recent');
        };
        wide.appendChild(wb);
        return;
      }
      const n = c.key === 'fav' ? live.filter(i => i.favorite).length
        : live.filter(i => i.kind === c.key).length;
      const b = el('button', 'hcard ' + c.cls,
        `<span class="hc-ico">${ic(c.icon, 24)}</span><b>${c.label}</b><small data-v="${LAST_COUNTS[c.key] || 0}">${LAST_COUNTS[c.key] || 0} عنصر</small>`);
      b.dataset.key = c.key;
      b.onclick = () => {
        if (b.dataset.dragged) return; /* ما ينفتح التصنيف بعد السحب */
        if (c.key === 'fav') { show('favorites'); return; }
        S.kindFilter = c.key; S.query = ''; show('recent');
      };
      grid.appendChild(b);
      LAST_COUNTS[c.key] = n;
      animCount(b.querySelector('small'), n, ' عنصر');
    });
    initCardDrag(grid);
  }
  try { startDua(); } catch (e) { }
  const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
  set('#m-trash', trashedItems().length + ' عنصر');
  set('#m-secrets', live.filter(i => i.kind === 'secret').length + ' عنصر');
  set('#m-tags', Array.from(new Set(live.flatMap(i => i.tags || []))).length + ' تصنيف');
  set('#m-fav', live.filter(i => i.favorite).length + ' عنصر');
  const used = live.reduce((a, i) => a + Number(i.file_size || 0), 0);
  let total = 0, free = 0;
  try { const o = JSON.parse((window.MMNative && window.MMNative.deviceStorage && window.MMNative.deviceStorage()) || '{}'); total = Number(o.total || 0); free = Number(o.free || 0); } catch (e) { }
  /* الأرقام والوحدات داخل <span dir="ltr"> حتى لا ينقلب ترتيبها داخل النص العربي */
  const num = v => '<span class="num" dir="ltr">' + v + '</span>';
  const setH = (id, h) => { const n = $(id); if (n) n.innerHTML = h; };
  setH('#st-storage', 'مستخدم ' + num(bytes(used)));
  setH('#st-free', total ? ('متاح ' + num(bytes(free))) : '');
  setH('#st-total-line', total ? ('من ' + num(bytes(total))) : '');
  const storageLine = u => total
    ? ('المستخدم ' + num(bytes(u)) + ' · المتاح ' + num(bytes(free)) + ' من ' + num(bytes(total)))
    : ('المستخدم ' + num(bytes(u)));
  setH('#menu-storage-line', storageLine(used));
  /* عداد متدحرج لرقم المساحة المستخدمة */
  const prevUsed = Number(LAST_COUNTS['__storage'] || 0);
  LAST_COUNTS['__storage'] = used;
  if (!MM_REDUCE && used !== prevUsed && window.requestAnimationFrame) {
    const node = $('#menu-storage-line'), t0 = performance.now(), dur = 380;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      if (node) node.innerHTML = storageLine(prevUsed + (used - prevUsed) * e);
      if (k < 1) window.requestAnimationFrame(step);
      else if (node) node.innerHTML = storageLine(used);
    };
    window.requestAnimationFrame(step);
  }
  const bar = $('#st-bar'); if (bar) bar.style.width = (total ? Math.min(100, (total - free) / total * 100) : 0) + '%';
  const st = $('#st-sync'); if (st) st.textContent = syncLabel();
  const sw = $('#btn-auto-bk-2');
  if (sw) {
    let on = false;
    try { on = !!(window.MMNative && window.MMNative.autoBackupEnabled && window.MMNative.autoBackupEnabled()); } catch (e) { }
    sw.classList.toggle('on', on); sw.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const recent = $('#home-recent');
  if (recent) {
    recent.innerHTML = '';
    live.slice(0, 5).forEach(i => recent.appendChild(itemRow(i)));
    if (!live.length) recent.appendChild(el('div', 'empty', 'ما فيه شيء محفوظ بعد.<br>اضغط + وأضف أول شيء.'));
  }
  renderBackupCard();
}

function renderReminder() {
  const box = $('#reminder');
  const dot0 = $('#bell-dot'); if (dot0) dot0.hidden = !reminderDue();
  if (!box) return;
  const d = DB.load();
  const last = (d.backups || []).slice(-1)[0];
  if (!last) {
    $('#reminder-text').textContent = 'ما سويت نسخة احتياطية بعد — خذ نسخة واحفظها برا الجوال.';
    box.hidden = false; return;
  }
  const days = Math.floor((Date.now() - new Date(last.created_at).getTime()) / 86400000);
  if (days >= 7) {
    $('#reminder-text').textContent = 'مر ' + days + ' يوم على آخر نسخة. خذ نسخة جديدة.';
    box.hidden = false; return;
  }
  box.hidden = true;
}

function renderBackupCard() {
  const d = DB.load();
  const last = (d.backups || []).slice(-1)[0];
  const set = (id, v) => { const n = $(id); if (n) n.textContent = v; };
  set('#bk-when', last ? when(last.created_at) : '—');
  set('#bk-size', last ? bytes(last.bytes) : '—');
  set('#bk-enc', last ? (last.encrypted ? 'نعم' : 'لا') : '—');
  { const meta = $('#bk-meta'), empty = $('#bk-empty'); if (meta) meta.hidden = !last; if (empty) empty.hidden = !!last; }
  set('#bk-last', last ? ('آخر نسخة: ' + when(last.created_at) + ' · ' + bytes(last.bytes)) : 'ما سويت نسخة بعد');
  set('#bk-alert', last ? ('آخر نسخة ' + when(last.created_at) + ' · ' + bytes(last.bytes)) : 'ما سويت نسخة احتياطية من فترة – خلنا نسويها الحين');
  let hasNative = false;
  try { hasNative = !!(window.MMNative && window.MMNative.hasLastBackup && window.MMNative.hasLastBackup()); } catch (e) { }
  const sb = $('#btn-share-backup'); if (sb) sb.hidden = !(last || hasNative);
}

async function renderClean() {
  const box = $('#clean-list'); if (!box) return;
  box.innerHTML = '';
  box.appendChild(el('div', 'empty', 'نفحص الملفات…'));
  if (!NATIVE) { box.innerHTML = ''; box.appendChild(el('div', 'empty', 'تنظيف المساحة يشتغل في تطبيق الجوال فقط.')); return; }
  let data = {};
  try { data = JSON.parse(window.MMNative.scanStorage() || '{}'); } catch (e) { data = {}; }
  box.innerHTML = '';
  // ما نعرض ملفات التطبيق الداخلية (مثل snapshot.json) — حذفها يكسر النسخ التلقائي
  const isUserFile = p => /^\/(storage|sdcard)\//.test(String(p || ''));
  const big = (data.big || []).filter(f => isUserFile(f.path));
  const dupes = (data.dupes || []).map(g => Object.assign({}, g, { paths: (g.paths || []).filter(isUserFile) }))
    .filter(g => g.paths.length > 1);
  if (!big.length && !dupes.length) { box.appendChild(el('div', 'empty', 'ما لقينا ملفات كبيرة أو مكررة.')); return; }
  if (big.length) {
    box.appendChild(el('div', 'section-head', '<h4>أكبر الملفات</h4>'));
    big.forEach(f => box.appendChild(cleanRow(f.path, bytes(f.size), 'حذف')));
  }
  if (dupes.length) {
    box.appendChild(el('div', 'section-head', '<h4>ملفات مكررة</h4>'));
    dupes.forEach(g => {
      const paths = g.paths || [];
      paths.slice(1).forEach(p => box.appendChild(cleanRow(p, bytes(g.size) + ' · مكرر', 'حذف المكرر')));
    });
  }
}

function cleanRow(path, sub, action) {
  const row = el('div', 'clean-row', `<div><b>${esc(String(path).split('/').pop())}</b><div class="path">${esc(sub)}</div></div>`);
  const b = el('button', 'chip danger', action);
  b.onclick = async () => {
    const ok = confirm('حذف هذا الملف نهائياً؟\n' + path);
    if (!ok) return;
    const done = window.MMNative.deleteFile(path);
    toast(done ? 'انحذف' : 'ما انحذف', 3000);
    if (done) renderClean();
  };
  row.appendChild(b);
  return row;
}

/* ---------------- quick capture: share sheet, voice, camera ---------------- */
function kindFromMime(mime, name) {
  const m = String(mime || '');
  const n = String(name || '').toLowerCase();
  if (m.startsWith('image/')) return 'image';
  if (m.startsWith('video/')) return 'video';
  if (m.startsWith('audio/')) return 'audio';
  if (m === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  return 'file';
}

function pushItemFront(row) {
  if (!row) return;
  const i = S.items.findIndex(x => x && x.id === row.id);
  if (i >= 0) S.items.splice(i, 1);
  S.items.unshift(row);
}
/* حارس التكرار: نفس الملف (الاسم + الحجم + النوع) خلال دقيقتين ما ينضاف مرتين */
function isFreshDuplicate(kind, name, size) {
  if (!name || !size) return false;
  const now = Date.now();
  return (S.items || []).some(i => !i.deleted_at && i.kind === kind && i.file_name === name &&
    Number(i.file_size) === Number(size) && i.created_at &&
    (now - new Date(i.created_at).getTime()) < 120000);
}
async function quickAdd(o) {
  const id = uuid();
  const row = {
    id, kind: o.kind, title: o.title || KIND_NAME[o.kind] || '', body: o.body || '',
    url: o.url || null, tags: o.tags || [], folder_id: S.folderId || null
  };
  if (o.file && isFreshDuplicate(o.kind, o.file.name, o.file.size)) {
    toast('نفس الملف موجود عندك — ما أضفناه مرتين');
    return null;
  }
  if (o.file) {
    const path = await uploadFile(o.file, id, () => { });
    row.file_path = path; row.file_name = o.file.name; row.file_mime = o.file.type || 'application/octet-stream'; row.file_size = o.file.size;
  }
  if (o.remind_at) row.remind_at = o.remind_at;
  if (o.ocr) row.ocr = o.ocr;
  const ins = await rest('items', { method: 'POST', body: row });
  if (ins && ins[0] && ins[0].created_at) row.created_at = ins[0].created_at;
  if (!row.created_at) row.created_at = new Date().toISOString();
  pushItemFront(row);
  saveCache(); refreshLists();
  if (row.remind_at) scheduleNoteReminder(row);
  toast('انحفظ في ذاكرتي');
  logActivity('إضافة', (KIND_NAME[row.kind] || row.kind) + ': ' + (row.title || ''));
  return row;
}

function scheduleNoteReminder(it) {
  if (!NATIVE || !it.remind_at) return;
  try {
    const when = new Date(it.remind_at).getTime();
    if (!when || when < Date.now()) return;
    window.MMNative.scheduleReminder(it.id, it.title || KIND_NAME[it.kind] || 'تذكير', it.body ? String(it.body).slice(0, 120) : 'موعد التذكير', when);
  } catch (e) { }
}

async function importSharedFile(j) {
  const b64 = (() => { try { return window.MMNative.getAppFile(j.key); } catch (e) { return ''; } })();
  if (!b64) { toast('ما قدرنا نقرأ الملف المشترك'); return; }
  const blob = b64ToBlob(b64);
  const file = new File([blob], j.name || 'shared', { type: j.mime || 'application/octet-stream' });
  const kind = kindFromMime(j.mime, j.name);
  await quickAdd({ kind, title: j.name || KIND_NAME[kind], body: j.text || '', file });
}

function goBack() {
  if (S.searchOpen) { closeSearch(); refreshLists(); show('home', true); return; }
  const prev = NAV.pop();
  /* الرجوع من أي قسم يرجّع الرئيسية كاملة بلا تصفية ولا بحث (مهما كان مصدر الدخول) */
  if (S.kindFilter || S.query) { S.kindFilter = null; S.query = ''; show('home', true); return; }
  show(prev && prev !== S.route ? prev : 'home', true);
}
function mmBack() {
  const open = document.querySelector('.sheet:not([hidden])');
  if (open) { closeSheets(); return 'sheet'; }
  if (S.route && S.route !== 'home') { goBack(); return 'home'; }
  return 'exit';
}

const MM_EXTRA = {
  onBack() { return mmBack(); },
  onShare(json) {
    let j = {};
    try { j = JSON.parse(json); } catch (e) { console.log('onShare parse fail ' + e); return; }
    console.log('onShare ' + JSON.stringify(j));
    if (j.kind === 'file') { importSharedFile(j).catch(e => { console.log('importShared fail ' + e); toast('ما انحفظ: ' + e.message); }); return; }
    const text = j.text || '';
    const isLink = /^https?:\/\//i.test(text.trim());
    quickAdd({
      kind: isLink ? 'link' : 'note',
      title: j.title || (isLink ? text.trim().slice(0, 60) : text.trim().slice(0, 40) || 'ملاحظة'),
      body: isLink ? '' : text, url: isLink ? text.trim() : null
    }).then(() => console.log('shared item added')).catch(e => { console.log('quickAdd fail ' + e); toast('ما انحفظ: ' + e.message); });
  },

  onCapture(kind, key, name, size) {
    captureDone(kind, key, name, Number(size) || 0);
  },

  /* ما فيه تطبيق كاميرا على الجوال: نقولها بصراحة بدل «ما تم التصوير» */
  onNoCamera() {
    setCaptureBusy(false);
    toast('ما فيه تطبيق كاميرا على جوالك', 4000);
  },

  onPdf(key, name, size) {
    scanMode = false; scanKeys = []; updateScanBar();
    if (!key) { toast('ما قدرنا نسوي الـ PDF', 3500); return; }
    importPdf(key, name, Number(size) || 0).catch(e => toast('ما انحفظ: ' + e.message, 4000));
  },

  onShareOut(ok) {
    if (!ok) toast('ما قدرنا نفتح المشاركة', 3500);
  },

  onReminder(ok) {
    if (!ok) toast('ما قدرنا نظبط التذكير على هذا الجوال', 4000);
  }
};

let scanMode = false, scanKeys = [];
function scanStamp() {
  const t = new Date(), p2 = (n) => String(n).padStart(2, '0');
  return p2(t.getDate()) + '-' + p2(t.getMonth() + 1) + ' ' + p2(t.getHours()) + ':' + p2(t.getMinutes());
}
function updateScanBar() {
  const b = $('#scan-bar'); if (!b) return;
  b.hidden = !scanMode;
  const c = $('#scan-count'); if (c) c.textContent = scanKeys.length ? ('صور: ' + scanKeys.length) : 'صوّر الورقة';
}
function startScan() { scanMode = true; scanKeys = []; updateScanBar(); window.MMNative.takePhotoNow(); }
function cancelScan() { scanMode = false; scanKeys = []; updateScanBar(); }
async function finishScan() {
  if (!scanKeys.length) { toast('صوّر ورقة أول'); return; }
  toast('نجهّز الـ PDF…', 2500);
  window.MMNative.makePdf(JSON.stringify(scanKeys), 'مستند ' + scanStamp() + '.pdf');
}
async function importPdf(key, name, size) {
  const b64 = (() => { try { return window.MMNative.getAppFile(key); } catch (e) { return ''; } })();
  if (!b64) { toast('ما قدرنا نقرأ الملف'); return; }
  const file = new File([b64ToBlob(b64, 'application/pdf')], name || 'مستند.pdf', { type: 'application/pdf' });
  await quickAdd({ kind: 'pdf', title: String(name || 'مستند').replace(/\.pdf$/i, ''), file });
}

async function captureDone(kind, key, name, size) {
  if (scanMode) {
    if (!key) { toast('ما تم التصوير', 3000); updateScanBar(); return; }
    scanKeys.push(key); updateScanBar();
    setTimeout(() => { try { window.MMNative.takePhotoNow(); } catch (e) { } }, 500);
    return;
  }
  if (!key) {
    setCaptureBusy(false);
    toast(kind === 'voice' ? 'ما تم التسجيل' : 'ما تم التصوير، جرّب مرة ثانية', 3500);
    return;
  }
  try {
    const b64 = window.MMNative.getAppFile(key);
    if (!b64) throw new Error('الملف مو موجود');
    const blob = b64ToBlob(b64);
    const mime = kind === 'voice' ? 'audio/mp4' : 'image/jpeg';
    const file = new File([blob], name || key, { type: mime });
    const t = new Date(), p2 = (n) => String(n).padStart(2, '0');
    const stamp = p2(t.getDate()) + '-' + p2(t.getMonth() + 1) + ' ' + p2(t.getHours()) + ':' + p2(t.getMinutes());
    let ocr = '';
    if (kind !== 'voice' && NATIVE) {
      try { toast('نقرأ النص من الصورة…', 2000); ocr = window.MMNative.ocrImage(b64) || ''; } catch (e) { ocr = ''; }
    }
    await quickAdd({ kind: kind === 'voice' ? 'audio' : 'image', title: (kind === 'voice' ? 'تسجيل صوتي · ' : 'صورة · ') + stamp, file, ocr });
    closeSheets();
  } catch (e) { toast('ما انحفظ: ' + e.message, 4000); }
  setCaptureBusy(false);
}

let captureBusy = false;
function setCaptureBusy(busy, which) {
  captureBusy = busy;
  const v = $('#btn-voice'); const c = $('#btn-camera');
  if (v) v.textContent = busy && which === 'voice' ? 'إيقاف التسجيل ■' : 'تسجيل صوتي';
  if (c) c.disabled = busy;
  if (busy && which === 'voice') toast('جاري التسجيل… اضغط مرة ثانية للإيقاف', 4000);
}

function toggleVoice() {
  if (!NATIVE) { toast('التسجيل يشتغل في تطبيق الجوال', 3000); return; }
  if (captureBusy) { window.MMNative.stopVoice(); setCaptureBusy(false); return; }
  setCaptureBusy(true, 'voice');
  window.MMNative.startVoice();
}

function shootPhoto() {
  if (!NATIVE) { toast('الكاميرا تشتغل في تطبيق الجوال', 3000); return; }
  setCaptureBusy(true, 'photo');
  window.MMNative.takePhotoNow();
}

/* weekly backup nudge as a real phone notification */
function scheduleBackupNudge() {
  if (!NATIVE) return;
  try {
    const d = DB.load();
    const last = (d.backups || []).slice(-1)[0];
    const base = last ? new Date(last.created_at).getTime() : Date.now();
    const at = base + 7 * 86400000;
    if (at <= Date.now()) { window.MMNative.notifyNow('نسختك الاحتياطية', 'مر أسبوع على آخر نسخة. خذ نسخة واحفظها برا الجوال.'); return; }
    window.MMNative.scheduleReminder('weekly-backup', 'نسختك الاحتياطية', 'مر أسبوع على آخر نسخة. خذ نسخة واحفظها برا الجوال.', at);
  } catch (e) { }
}

function renderMenu() {
  const mv = $('#menu-version'); if (mv) mv.textContent = VERSION;
  const mi2 = $('#menu-theme-ico');
  if (mi2) mi2.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
  const dot = $('#bell-dot');
  if (dot) dot.hidden = !reminderDue();
}

function reminderDue() {
  const d = DB.load();
  const last = (d.backups || []).slice(-1)[0];
  if (!last) return true;
  const days = (Date.now() - new Date(last.created_at).getTime()) / 86400000;
  return days >= 7;
}

function renderAbout() {
  const av = $('#about-version'); if (av) av.textContent = String(VERSION).replace(/-native$/i, '');
}

/* ---------------- update ---------------- */
const UPDATE_URL = 'https://abdullah713707297-hub.github.io/version.json';
function updateUrlNow() { try { var o = localStorage.getItem('mm_update_url'); if (o) return o; } catch (e) { } return UPDATE_URL; }

function localCode() {
  try { if (NATIVE && window.MMNative.appVersionCode) return Number(window.MMNative.appVersionCode()) || 0; } catch (e) { }
  return 0;
}

async function checkUpdate(manual) {
  const hint = $('#update-hint');
  const say = (t) => { if (hint) hint.textContent = t; };
  say('نتأكد من التحديثات…');
  let info = null;
  try {
    const r = await fetch(updateUrlNow() + '?t=' + Date.now(), { cache: 'no-store' });
    info = await r.json();
  } catch (e) { info = null; }
  if (!info || !info.apk_version_code) { say('ما قدرنا نوصل لخادم التحديث. جرّب بعد شوي.'); return; }
  const have = localCode();
  if (!have) { say('التحديث يشتغل في تطبيق الجوال بس.'); return; }
  if (Number(info.apk_version_code) <= have) {
    say('عندك آخر نسخة (' + VERSION + ').');
    if (manual) toast('ما فيه تحديث — عندك آخر نسخة', 3000);
    return;
  }
  say('فيه نسخة أحدث (' + (info.version || '') + '). بننزّلها ونثبّتها فوق نسختك، وبياناتك تبقى.');
  showUpdateCard(info);
  toast('فيه تحديث جديد', 3000);
  if (manual) startUpdate(info.apk);
}

/** بطاقة «فيه تحديث» في الواجهة الرئيسية: تعرض نسخة جديدة + الإضافات من notes */
function showUpdateCard(info) {
  try {
    const c = $('#upd-card'); if (!c || !info) return;
    if (LS.get('mm_upd_skip') === String(info.apk_version_code)) return;
    const t = $('#upd-title'); if (t) t.textContent = 'تحديث جديد متاح' + (info.version ? (' · ' + info.version) : '');
    const n = $('#upd-notes'); if (n) n.textContent = info.notes || 'فيه إصدار أحدث من ذاكرتي، وبياناتك تبقى كما هي.';
    const go = $('#upd-go'); if (go) go.onclick = () => startUpdate(info.apk);
    const lt = $('#upd-later'); if (lt) lt.onclick = () => { LS.set('mm_upd_skip', String(info.apk_version_code)); c.hidden = true; };
    c.hidden = false;
  } catch (e) { }
}

function startUpdate(url) {
  const hint = $('#update-hint');
  if (hint) hint.textContent = 'بننزّل النسخة الجديدة…';
  try {
    window.MMNative.installUpdate(url);
  } catch (e) {
    if (hint) hint.textContent = 'ما قدرنا نبدأ التحديث.';
  }
}

/* زر إضافة خاص بكل قسم: يفتح المصدر مباشرة (معرض/كاميرا/محرر/منتقي/مسجّل) */
const SEC_ADD = {
  image: [{ label: 'إضافة صورة', ico: '🖼️', act: 'gallery' }, { label: 'بالكاميرا', ico: '📷', act: 'camera' }],
  video: [{ label: 'إضافة فيديو', ico: '🎬', act: 'gallery' }],
  audio: [{ label: 'تسجيل صوتي', ico: '🎙️', act: 'voice' }],
  file: [{ label: 'إضافة ملف', ico: '📎', act: 'gallery' }],
  note: [{ label: 'إضافة نص', ico: '📝', act: 'editor' }],
  link: [{ label: 'إضافة رابط', ico: '🔗', act: 'editor' }],
  code: [{ label: 'إضافة كود', ico: '💻', act: 'editor' }],
  secret: [{ label: 'إضافة كلمة سر', ico: '🔐', act: 'editor' }],
  pdf: [{ label: 'إضافة مستند', ico: '📄', act: 'gallery' }]
};
function secAdd(kind, act) {
  if (act === 'camera') { shootPhoto(); return; }
  if (act === 'voice') { toggleVoice(); return; }
  openAdd(kind);
  if (act === 'gallery') setTimeout(() => { const f = $('#e-file'); if (f) f.click(); }, 280);
}
function renderSecAdd() {
  const box = $('#sec-add'); if (!box) return;
  box.innerHTML = '';
  const kind = S.kindFilter;
  const defs = kind && SEC_ADD[kind];
  if (!defs) { box.hidden = true; return; }
  box.hidden = false;
  box.className = 'phx-foot' + (defs.length > 1 ? '' : ' one');
  const pri = defs[0];
  const pb = el('button', 'phx-add pri', '+ ' + pri.label);
  pb.onclick = () => secAdd(kind, pri.act);
  box.appendChild(pb);
  if (defs[1]) {
    const sec = defs[1];
    const camSvg = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>';
    const sb = el('button', 'phx-add sec', (sec.act === 'camera' ? camSvg : '') + sec.label);
    sb.onclick = () => secAdd(kind, sec.act);
    box.appendChild(sb);
  }
}
/* شبكة مصغرات للأقسام المرئية (صور/فيديو): الصورة نفسها بدل صف بأيقونة */
function mediaTile(it) {
  const d = el('div', 'media-tile');
  d.dataset.id = it.id;
  const cover = el('div', 'mt-cover');
  const media = document.createElement(it.kind === 'video' ? 'video' : 'img');
  if (it.kind === 'video') { media.muted = true; media.playsInline = true; media.preload = 'metadata'; }
  else { media.loading = 'lazy'; media.alt = it.title || ''; }
  cover.appendChild(media);
  const ph = el('span', 'mt-ph', '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/></svg>');
  cover.appendChild(ph);
  if (it.file_path) {
    signedUrl(it.file_path).then(u => {
      media.src = u;
      media.style.display = 'block';
      ph.style.display = 'none';
      if (it.kind === 'video') {
        media.addEventListener('loadeddata', function once() {
          media.removeEventListener('loadeddata', once);
          try { media.currentTime = Math.min(0.4, (media.duration || 1) / 4); } catch (e) { }
        });
        media.addEventListener('loadedmetadata', () => {
          if (media.duration && isFinite(media.duration)) {
            const d = Math.round(media.duration);
            const mm = Math.floor(d / 60), ss = d % 60;
            cover.appendChild(el('span', 'mt-dur', mm + ':' + (ss < 10 ? '0' + ss : ss)));
          }
        });
        cover.appendChild(el('span', 'mt-play', '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>'));
      }
    }).catch(() => { media.style.display = 'none'; });
  } else { media.style.display = 'none'; }
  const fav = el('button', 'mt-fav' + (it.favorite ? ' on' : ''), it.favorite ? '★' : '☆');
  fav.onclick = (ev) => { ev.stopPropagation(); toggleFav(it); };
  cover.appendChild(fav);
  d.appendChild(cover);
  d.appendChild(el('div', 'mt-name', `<span dir="auto">${esc(it.title || it.file_name || 'بدون عنوان')}</span>`));
  const meta = it.kind === 'video' ? (it.file_size ? bytes(it.file_size) : 'فيديو') : when(it.created_at);
  d.appendChild(el('div', 'mt-meta', esc(meta)));
  d.onclick = () => openItem(it);
  return d;
}
function renderRecent() {
  const box = $('#recent-list'); if (!box) return;
  box.innerHTML = '';
  let list = activeItems();
  if (S.kindFilter) list = list.filter(i => i.kind === S.kindFilter);
  if (S.query) {
    const q = S.query.toLowerCase();
    list = list.filter(i => (i.title || '').toLowerCase().includes(q) || (i.body || '').toLowerCase().includes(q) ||
      (i.url || '').toLowerCase().includes(q) || (i.file_name || '').toLowerCase().includes(q) ||
      (i.ocr || '').toLowerCase().includes(q) ||
      (i.tags || []).join(' ').toLowerCase().includes(q));
  }
  const cat = CATS.find(c => c.kind === S.kindFilter);
  const t = $('#recent-title'); if (t) t.textContent = cat ? cat.label : (S.query ? 'نتائج البحث' : 'الحديثة');
  const cnt = $('#recent-count');
  if (cnt) cnt.textContent = !list.length ? 'ما فيه شيء' : (list.length === 1 ? 'عنصر واحد' : list.length === 2 ? 'عنصرين' : list.length + ' عناصر');
  const si = $('#search');
  if (si) {
    const ph = { image: 'ابحث في صورك', video: 'ابحث في فيديوهاتك', audio: 'ابحث في تسجيلاتك',
      file: 'ابحث في ملفاتك', note: 'ابحث في ملاحظاتك', link: 'ابحث في روابطك', pdf: 'ابحث في مستنداتك' }[S.kindFilter] || 'ابحث في محفوظاتك';
    si.placeholder = ph;
  }
  renderSecAdd();
  const gridKind = S.kindFilter === 'image' || S.kindFilter === 'video';
  box.className = gridKind ? 'list grid2' : 'list';
  const sortMode = S.secSort || 'new';
  if (sortMode === 'old') list = list.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  else if (sortMode === 'name') list = list.slice().sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ar'));
  list.forEach(i => box.appendChild(gridKind ? mediaTile(i) : itemRow(i)));
  if (!list.length) box.appendChild(el('div', 'empty', S.query ? ('ما لقينا شيء عن «' + S.query + '».') : 'ما فيه شيء هنا.'));
}

function renderLibrary() {
  const list = $('#lib-items'); list.innerHTML = '';
  const foldersBox = $('#folders'); foldersBox.innerHTML = '';
  const crumbs = $('#crumbs'); crumbs.innerHTML = '';
  crumbs.appendChild(el('button', '', 'المكتبة')).onclick = () => { S.folderId = null; renderLibrary(); };
  let cur = S.folders.find(f => f.id === S.folderId);
  const chain = [];
  while (cur) { chain.unshift(cur); cur = S.folders.find(f => f.id === cur.parent_id); }
  chain.forEach(f => {
    crumbs.appendChild(el('span', '', '›'));
    crumbs.appendChild(el('button', '', esc(f.name))).onclick = () => { S.folderId = f.id; renderLibrary(); };
  });
  $('#lib-title').textContent = chain.length ? chain[chain.length - 1].name : 'المكتبة';

  const kids = S.folders.filter(f => (f.parent_id || null) === (S.folderId || null));
  kids.forEach(f => {
    const n = activeItems().filter(i => i.folder_id === f.id).length;
    const d = el('div', 'folder', `<span style="font-size:20px;color:${esc(f.color || '#d9b76a')}">📁</span><div><b>${esc(f.name)}</b><br><small>${n} عنصر</small></div>`);
    d.style.borderColor = (f.color || '#d9b76a') + '55';
    d.onclick = () => { S.folderId = f.id; renderLibrary(); };
    d.oncontextmenu = (e) => { e.preventDefault(); renameFolder(f); };
    foldersBox.appendChild(d);
  });
  // tag chips
  const tagBox = $('#tag-bar');
  if (tagBox) {
    tagBox.innerHTML = '';
    const tags = Array.from(new Set(activeItems().flatMap(i => i.tags || []))).slice(0, 14);
    if (tags.length) {
      tags.forEach(t => {
        const c = el('button', 'chip' + (S.tag === t ? ' chip-on' : ''), esc(t));
        c.onclick = () => { S.tag = (S.tag === t ? null : t); renderLibrary(); };
        tagBox.appendChild(c);
      });
      if (S.tag) {
        const x = el('button', 'chip', '× إلغاء');
        x.onclick = () => { S.tag = null; renderLibrary(); };
        tagBox.appendChild(x);
      }
    }
  }
  let items = activeItems().filter(i => (i.folder_id || null) === (S.folderId || null));
  if (S.tag) items = activeItems().filter(i => (i.tags || []).includes(S.tag));
  if (S.sort === 'old') items = items.slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
  else if (S.sort === 'name') items = items.slice().sort((a, b) => (a.title || '').localeCompare(b.title || '', 'ar'));
  else if (S.sort === 'kind') items = items.slice().sort((a, b) => a.kind.localeCompare(b.kind));
  items.forEach(i => list.appendChild(itemRow(i)));
  if (!items.length && !kids.length) list.appendChild(el('div', 'empty', 'هذا المجلد فاضي.'));
}

function renderFavorites() {
  const box = $('#fav-list'); box.innerHTML = '';
  const favs = activeItems().filter(i => i.favorite);
  favs.forEach(i => box.appendChild(itemRow(i)));
  if (!favs.length) box.appendChild(el('div', 'empty', 'ما فيه مفضلة بعد. اضغط ☆ على أي عنصر.'));
}

function renderTrash() {
  const box = $('#trash-list'); box.innerHTML = '';
  const t = trashedItems();
  t.forEach(i => box.appendChild(itemRow(i, { trash: true })));
  if (!t.length) box.appendChild(el('div', 'empty', 'السلة فاضية.'));
}

/* ---------------- item ops ---------------- */
async function toggleFav(it) {
  const v = !it.favorite;
  it.favorite = v; saveCache(); refreshLists();
  try { await rest('items', { method: 'PATCH', filters: 'id=eq.' + it.id, body: { favorite: v } }); }
  catch (e) { it.favorite = !v; refreshLists(); toast('ما حفظ: ' + e.message); }
}
function refreshLists() {
  if (S.lang === 'en') setTimeout(() => applyLang('en'), 60);
  if (S.route === 'home') renderHome();
  if (S.route === 'library') renderLibrary();
  if (S.route === 'favorites') renderFavorites();
  if (S.route === 'trash') renderTrash();
  if (S.route === 'recent') renderRecent();
  if (S.route === 'backup') renderBackupCard();
}
async function softDelete(it) {
  closeSheets();
  it.deleted_at = nowISO(); saveCache(); refreshLists();
  try { await rest('items', { method: 'PATCH', filters: 'id=eq.' + it.id, body: { deleted_at: it.deleted_at } }); toast('نُقل لسلة المحذوفات'); }
  catch (e) { it.deleted_at = null; refreshLists(); toast('ما انحذف: ' + e.message); }
}
async function restoreItem(it) {
  it.deleted_at = null; saveCache(); refreshLists();
  try { await rest('items', { method: 'PATCH', filters: 'id=eq.' + it.id, body: { deleted_at: null } }); toast('رجع'); }
  catch (e) { toast('ما رجع: ' + e.message); }
}
async function purgeItem(it) {
  if (!confirm('حذف نهائي؟ ما يرجع أبداً.')) return;
  try {
    if (it.file_path) await storageRemove([it.file_path]);
    await rest('items', { method: 'DELETE', filters: 'id=eq.' + it.id });
    S.items = S.items.filter(x => x.id !== it.id); saveCache(); refreshLists(); toast('انحذف نهائياً');
  } catch (e) { toast('ما انحذف: ' + e.message); }
}
async function emptyTrash() {
  const t = trashedItems(); if (!t.length) return;
  if (!confirm('تفريغ السلة؟ (' + t.length + ' عنصر) ما ترجع.')) return;
  for (const it of t) { try { if (it.file_path) await storageRemove([it.file_path]); await rest('items', { method: 'DELETE', filters: 'id=eq.' + it.id }); } catch { } }
  S.items = S.items.filter(i => !i.deleted_at); saveCache(); refreshLists(); toast('تفضّت السلة');
}

/* ---------------- files live on this device (IndexedDB) ---------------- */
const IDB = (() => {
  let p = null, scope = null;
  const LEGACY_DB = 'mymemory_files';
  const dbName = () => LEGACY_DB + '::' + accountScope();
  const openRaw = (name) => new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => { const db = r.result; if (!db.objectStoreNames.contains('files')) db.createObjectStore('files'); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const allKeys = (db) => new Promise((res, rej) => {
    const t = db.transaction('files', 'readonly'), q = t.objectStore('files').getAllKeys();
    q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error);
  });
  const allVals = (db) => new Promise((res, rej) => {
    const t = db.transaction('files', 'readonly'), q = t.objectStore('files').getAll();
    q.onsuccess = () => res(q.result || []); q.onerror = () => rej(q.error);
  });
  /** مرة واحدة لكل حساب: ننسخ ملفات القاعدة القديمة (المشتركة) لقاعدة الحساب، والقديمة تبقى كما هي */
  const migrate = async () => {
    const sc = accountScope();
    try { if (localStorage.getItem('mm_files_migrated::' + sc)) return; } catch (e) { }
    try {
      const old = await openRaw(LEGACY_DB);
      const keys = await allKeys(old);
      if (keys.length) {
        const vals = await allVals(old);
        const nd = await openRaw(dbName());
        await new Promise((res, rej) => {
          const t = nd.transaction('files', 'readwrite'), st = t.objectStore('files');
          keys.forEach((k, i) => st.put(vals[i], k));
          t.oncomplete = res; t.onerror = () => rej(t.error);
        });
        nd.close();
      }
      old.close();
    } catch (e) { }
    try { localStorage.setItem('mm_files_migrated::' + sc, '1'); } catch (e) { }
  };
  const open = () => {
    const sc = accountScope();
    if (p && scope === sc) return p;
    scope = sc; p = migrate().then(() => openRaw(dbName()));
    return p;
  };
  const run = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('files', mode), s = t.objectStore('files');
      let req; try { req = fn(s); } catch (e) { rej(e); return; }
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  };
  return {
    put: (k, v) => run('readwrite', s => s.put(v, k)),
    get: (k) => run('readonly', s => s.get(k)),
    del: (k) => run('readwrite', s => s.delete(k)),
    keys: () => run('readonly', s => s.getAllKeys()),
    clear: () => run('readwrite', s => s.clear()),
    reset: () => { p = null; scope = null; }
  };
})();
const OBJ_URLS = {};
function safeName(name) { return (name || 'file').replace(/[^\w.\-]+/g, '_').slice(-80); }
async function uploadFile(file, itemId, onProgress) {
  if (file.size > MAX_FILE) throw new Error('الملف كبير جداً — الحد ' + bytes(MAX_FILE) + '.');
  const path = itemId + '/' + Date.now() + '_' + safeName(file.name);
  /* الملفات الكبيرة ما تنحفظ في IndexedDB (حصة المتصفح صغيرة) — النسخة الأصلية في مجلد التطبيق */
  if (!(NATIVE && file.size > 100 * 1024 * 1024)) {
    try { await IDB.put(path, { blob: file, name: file.name, mime: file.type || 'application/octet-stream', size: file.size }); }
    catch (e) { if (!NATIVE) throw e; console.log('IDB skip ' + file.size); }
  }
  if (NATIVE) {
    try {
      const nm = flatName(path);
      if (file.size <= 12 * 1024 * 1024) window.MMNative.putAppFile(nm, await blobToB64(file));
      else {
        /* الفيديو/الملفات الكبيرة: نكتبها على أجزاء 4 ميجا بدل تحميل الملف كله في الذاكرة */
        window.MMNative.beginAppFile(nm);
        for (let off = 0; off < file.size; off += 4 * 1024 * 1024) {
          const chunk = file.slice(off, off + 4 * 1024 * 1024);
          window.MMNative.appendAppFile(nm, await blobToB64(chunk));
        }
        const sz = window.MMNative.endAppFile(nm);
        console.log('BIGFILE ' + nm + ' ' + sz + '/' + file.size);
      }
    } catch (e) { }
  }
  if (onProgress) onProgress(1);
  return path;
}
async function storageRemove(paths) { for (const p of (paths || [])) { try { await IDB.del(p); } catch (e) { } } }
async function fileBlob(path) {
  if (NATIVE) {
    try { const b = window.MMNative.getAppFile(flatName(path)); if (b) return b64ToBlob(b); } catch (e) { }
  }
  const r = await IDB.get(path); return r ? r.blob : null;
}
async function signedUrl(path) {
  if (OBJ_URLS[path]) return OBJ_URLS[path];
  const b = await fileBlob(path);
  if (!b) throw new Error('الملف مو موجود على هذا الجهاز');
  const u = URL.createObjectURL(b); OBJ_URLS[path] = u; return u;
}
async function downloadFile(path, name) {
  if (NATIVE && window.MMNative && window.MMNative.saveOut) {
    try {
      const ok = window.MMNative.saveOut(flatName(path), name || 'file', '');
      toast(ok ? 'انحفظ في مجلد التنزيلات' : 'ما انحفظ الملف');
      return;
    } catch (e) { }
  }
  const u = await signedUrl(path);
  const a = document.createElement('a'); a.href = u; a.download = name || 'file';
  document.body.appendChild(a); a.click(); a.remove();
}

/* ---------------- item view ---------------- */

/* ---------------- عارض الصور بملء الشاشة ---------------- */
let VZ = null;
function imgvApply() {
  const img = $('#imgv-img'); if (!img || !VZ) return;
  img.style.transform = 'translate(' + VZ.x + 'px,' + VZ.y + 'px) scale(' + VZ.s + ')';
}
async function openImageViewer(it) {
  const v = $('#imgv'); if (!v) return;
  const img = $('#imgv-img'), t = $('#imgv-title');
  if (t) t.textContent = it.title || it.file_name || 'صورة';
  try {
    const url = await signedUrl(it.file_path);
    if (img) img.src = url;
  } catch (e) { toast('ما فتحنا الصورة: ' + e.message); return; }
  VZ = { s: 1, x: 0, y: 0, it: it };
  if (img) { img.style.maxWidth = '100%'; img.style.maxHeight = '100%'; }
  imgvApply();
  v.hidden = false; v.classList.add('on');
}
function closeImageViewer() {
  const v = $('#imgv'); if (!v) return;
  v.classList.remove('on'); v.hidden = true;
  const img = $('#imgv-img'); if (img) { img.removeAttribute('src'); img.style.transform = ''; }
  VZ = null;
}
function initImageViewer() {
  const v = $('#imgv'); if (!v) return;
  const x = $('#imgv-x'); if (x) x.onclick = closeImageViewer;
  const img = $('#imgv-img');
  const pts = new Map(); let start = null, base = null;
  const dist = () => { const a = Array.from(pts.values()); return Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); };
  v.addEventListener('pointerdown', (e) => {
    if (!VZ) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { v.setPointerCapture(e.pointerId); } catch (err) { }
    if (pts.size >= 2) { base = { d: dist(), s: VZ.s }; start = null; }
    else { start = { x: e.clientX, y: e.clientY, sx: VZ.x, sy: VZ.y }; }
  });
  v.addEventListener('pointermove', (e) => {
    if (!VZ || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2 && base && base.d) {
      VZ.s = Math.min(5, Math.max(1, base.s * (dist() / base.d)));
      imgvApply();
    } else if (pts.size === 1 && start) {
      VZ.x = start.sx + (e.clientX - start.x);
      VZ.y = start.sy + (e.clientY - start.y);
      imgvApply();
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) base = null;
    if (pts.size === 0) {
      start = null;
      if (VZ && VZ.s <= 1.02) { VZ.s = 1; VZ.x = 0; VZ.y = 0; imgvApply(); }
    }
  };
  let lastTap = 0, lastPos = null;
  v.addEventListener('pointerup', (e) => {
    up(e);
    /* دبل تاب يدوي: ما نعتمد على حدث dblclick */
    if (!VZ) return;
    const now = Date.now();
    const p = { x: e.clientX, y: e.clientY };
    const near = lastPos && Math.abs(p.x - lastPos.x) < 40 && Math.abs(p.y - lastPos.y) < 40;
    if (now - lastTap < 700 && near) {
      if (VZ.s > 1.05) { VZ.s = 1; VZ.x = 0; VZ.y = 0; } else { VZ.s = 2.5; }
      imgvApply(); lastTap = 0; lastPos = null; return;
    }
    lastTap = now; lastPos = p;
  });
  v.addEventListener('pointercancel', up);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && VZ) closeImageViewer(); });
}
function openItem(it) {
  /* الضغط على أي عنصر يفتح ورقة الخيارات (بلاطات مربعة)، والفتح الكامل من زر «فتح» */
  return openItemSheet(it);
}
/* فتح عنصر ببرنامجه: صورة → العارض، فيديو/صوت → المشغّل داخل الورقة، غيرها → تطبيق الجوال (APK → المثبّت) */
function openItemFile(it) {
  if (!it) return;
  const mime = it.file_mime || '';
  if (it.kind === 'image' || mime.indexOf('image/') === 0) { closeSheets(); openImageViewer(it); return; }
  const isAv = it.kind === 'video' || it.kind === 'audio' || mime.indexOf('video/') === 0 || mime.indexOf('audio/') === 0;
  if (isAv) {
    const m = document.querySelector('#iv-media video, #iv-media audio');
    if (m) {
      try { m.play(); } catch (e) { }
      try { m.scrollIntoView({ block: 'center' }); } catch (e) { }
      toast(m.paused ? 'اضغط تشغيل في المشغّل' : 'شغّلناه', 2500);
      return;
    }
  }
  if (!it.file_path) { toast('ما فيه ملف مرفق'); return; }
  if (!NATIVE || !window.MMNative || !window.MMNative.openOut) {
    toast('الفتح ببرنامج الجوال يشتغل في التطبيق فقط', 3000);
    return;
  }
  let ok = false;
  try { ok = window.MMNative.openOut(flatName(it.file_path), mime || 'application/octet-stream', it.file_name || it.title || 'ملف'); }
  catch (e) { toast('ما فتحناه: ' + e.message, 4000); return; }
  if (!ok) toast('ما فيه تطبيق على جوالك يفتح هذا النوع', 5000);
}
async function openItemSheet(it) {
  /* ورقة خيارات العنصر بنمط التصميم: رأس بأيقونة النوع + الاسم + الحجم/الوقت + إغلاق،
     زر رئيسي، صف ثلاث أزرار (تنزيل/مشاركة/مفضلة)، ثم صفوف تعديل/النسخ السابقة/حذف */
  const box = $('#item-body');
  const sv = (p) => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + p + '</svg>';
  const I = {
    dl: sv('<path d="M12 4v11"/><path d="M7 12l5 5 5-5"/><path d="M5 20h14"/>'),
    share: sv('<circle cx="18" cy="6" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8 15.8 7.2M8.2 13.2l7.6 3.6"/>'),
    fav: sv('<path d="m12 3.8 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.5 10l5.9-.9z"/>'),
    edit: sv('<path d="M4 20h4L20 8a2.8 2.8 0 0 0-4-4L4 16z"/>'),
    vers: sv('<path d="M4 12a8 8 0 1 0 3-6.2"/><path d="M4 4v4h4"/><path d="M12 8v4l3 2"/>'),
    del: sv('<path d="M4.5 7h15"/><path d="M9.5 7V4.8h5V7"/><path d="M6.5 7l1 12.2h9l1-12.2"/>'),
    play: sv('<path d="M8 5.5v13l11-6.5z"/>'),
    open: sv('<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>')
  };
  const isLink = it.kind === 'link';
  const hasFile = !!it.file_path;
  const isAv = it.kind === 'video' || it.kind === 'audio';
  let priId = 'iv-edit2', priTxt = 'تعديل', priIco = I.edit;
  if (isLink) { priId = 'iv-open'; priTxt = 'فتح الرابط'; priIco = I.open; }
  else if (hasFile) { priId = 'iv-openfile'; priTxt = isAv ? 'تشغيل' : 'فتح الملف'; priIco = isAv ? I.play : I.open; }
  const meta = [hasFile && it.file_size ? bytes(it.file_size) : '', when(it.created_at)].filter(Boolean).join('، ');
  box.innerHTML = `<div class="shx">
    <div class="shx-head">
      <span class="shx-ico">${KIND_ICON[it.kind] || '📄'}</span>
      <div class="shx-info"><b dir="auto">${esc(it.title || KIND_NAME[it.kind] || 'بدون عنوان')}</b><small>${esc(meta)}</small></div>
      <button class="shx-x" id="iv-close" aria-label="إغلاق">✕</button>
    </div>
    <button class="shx-pri" id="${priId}"><span class="shx-pri-ico">${priIco}</span>${priTxt}</button>
    <div class="shx-tiles">
      ${hasFile ? '<button class="shx-tile" id="iv-dl">' + I.dl + 'تنزيل</button>' : ''}
      <button class="shx-tile" id="iv-share">${I.share}مشاركة</button>
      <button class="shx-tile${it.favorite ? ' on' : ''}" id="iv-fav">${I.fav}مفضلة</button>
    </div>
    ${isAv ? '<div class="iv-media shx-media" id="iv-media"></div>' : '<div id="iv-media" hidden></div>'}
    <div id="iv-content" class="shx-content"></div>
    <div class="shx-rows">
      ${it.kind !== 'secret' ? '<button class="shx-row" id="iv-edit">' + I.edit + 'تعديل</button>' : ''}
      ${hasFile ? '<button class="shx-row" id="iv-vers">' + I.vers + 'النسخ السابقة</button>' : ''}
      <button class="shx-row danger" id="iv-del">${I.del}حذف</button>
    </div>
  </div>`;
  openSheet('sheet-item');
  $('#iv-close').onclick = closeSheets;
  $('#iv-edit') && ($('#iv-edit').onclick = () => { closeSheets(); openEdit(it); });
  $('#iv-edit2') && ($('#iv-edit2').onclick = () => { closeSheets(); openEdit(it); });
  $('#iv-fav').onclick = () => { toggleFav(it); closeSheets(); };
  $('#iv-del').onclick = () => softDelete(it);
  $('#iv-open') && ($('#iv-open').onclick = () => window.open(it.url, '_blank', 'noopener'));
  $('#iv-share').onclick = () => shareItem(it);
  $('#iv-openfile') && ($('#iv-openfile').onclick = () => openItemFile(it));
  $('#iv-dl') && ($('#iv-dl').onclick = async () => { try { await downloadFile(it.file_path, it.file_name); } catch (e) { toast('ما نزل: ' + e.message); } });
  $('#iv-vers') && ($('#iv-vers').onclick = () => showVersions(it));

  const content = $('#iv-content');
  if (it.kind === 'secret') {
    content.innerHTML = `<div class="secret-box"><p class="small muted">${esc(it.secret_hint || 'كلمة سر مشفّرة')}</p>
      <div class="secret-val" id="sv">••••••••</div>
      <button class="btn btn-gold wide" id="sv-reveal">إظهار</button></div>`;
    $('#sv-reveal').onclick = async () => {
      try {
        const pass = await askVaultKey();
        if (!pass) return;
        const plain = await decryptText(it.secret_cipher, it.secret_iv, pass);
        $('#sv').textContent = plain;
        $('#sv-reveal').textContent = 'نسخ';
        $('#sv-reveal').onclick = () => { navigator.clipboard.writeText(plain); toast('انكوبت'); };
      } catch (e) { toast('ما فتح: ' + e.message); }
    };
  } else if (it.body) {
    content.innerHTML = `<div class="iv-body">${esc(it.body)}</div>`;
  }
  if (it.tags && it.tags.length) content.insertAdjacentHTML('beforeend', it.tags.map(t => `<span class="tag">${esc(t)}</span>`).join(''));

  const media = $('#iv-media');
  if (it.file_path) {
    try {
      const url = await signedUrl(it.file_path);
      const mime = it.file_mime || '';
      if (mime.startsWith('image/')) media.innerHTML = `<img src="${url}" alt="${esc(it.title)}">`;
      else if (mime.startsWith('video/')) media.innerHTML = `<video src="${url}" controls playsinline></video>`;
      else if (mime.startsWith('audio/')) media.innerHTML = `<audio src="${url}" controls></audio>`;
      else if (mime === 'application/pdf') media.innerHTML = `<iframe src="${url}" style="width:100%;height:60vh;border:0;border-radius:14px"></iframe>`;
      else media.innerHTML = `<p class="small muted">${esc(it.file_name || 'ملف')} · ${bytes(it.file_size)}</p>`;
    } catch (e) { media.innerHTML = `<p class="small muted">ما قدرنا نجيب الملف: ${esc(e.message)}</p>`; }
  }
}
async function shareItem(it) {
  const text = it.title + (it.url ? '\n' + it.url : '') + (it.body ? '\n' + it.body.slice(0, 200) : '');
  try {
    if (it.file_path && window.MMNative && window.MMNative.shareOut) {
      /* الملف على الجهاز: نفتح ورقة المشاركة في أندرويد (درايف، واتساب، جوال ثاني) */
      window.MMNative.shareOut(flatName(it.file_path), it.file_name || 'ملف', it.file_mime || 'application/octet-stream');
      return;
    }
    if (it.file_path) {
      const url = await signedUrl(it.file_path);
      if (navigator.share) { await navigator.share({ title: it.title, text: it.title, url }); return; }
      await navigator.clipboard.writeText(url); toast('رابط الملف انكوب'); return;
    }
    if (navigator.share) await navigator.share({ title: it.title, text });
    else { await navigator.clipboard.writeText(text); toast('انكوب'); }
  } catch (e) { toast('ما تمت المشاركة'); }
}
async function showVersions(it) {
  try {
    const rows = await rest('item_versions', { filters: 'item_id=eq.' + it.id + '&order=created_at.desc' });
    $('#list-title').textContent = 'النسخ السابقة';
    const body = $('#list-body'); body.innerHTML = '';
    if (!rows || !rows.length) {
      body.appendChild(el('div', 'empty', 'ما فيه نسخ سابقة. أول نسخة تنحفظ لما تستبدل الملف.'));
    } else {
      rows.forEach(v => {
        const row = el('div', 'item', `<div class="ico">🗂️</div><div class="meta"><b>${esc(v.file_name || v.title || 'نسخة')}</b><span>${bytes(v.file_size)} · ${when(v.created_at)}</span></div><div class="act"><button data-v="1">تنزيل</button></div>`);
        row.querySelector('button').onclick = async () => {
          try { await downloadFile(v.file_path, v.file_name); } catch (e) { toast('ما نزل: ' + e.message); }
        };
        body.appendChild(row);
      });
    }
    openSheet('sheet-list');
  } catch (e) { toast('ما جبنا النسخ: ' + e.message); }
}

async function moveToFolder(it) {
  const body = $('#list-body'); body.innerHTML = '';
  $('#list-title').textContent = 'نقل إلى';
  const mk = (label, fid) => {
    const b = el('div', 'item', `<div class="meta"><b>${esc(label)}</b></div>`);
    b.onclick = async () => {
      try { await rest('items', { method: 'PATCH', filters: 'id=eq.' + it.id, body: { folder_id: fid } }); it.folder_id = fid; saveCache(); refreshLists(); closeSheets(); toast('انتقل'); }
      catch (e) { toast('ما انتقل: ' + e.message); }
    };
    body.appendChild(b);
  };
  mk('بدون مجلد', null);
  S.folders.forEach(f => mk(f.name, f.id));
  openSheet('sheet-list');
}

/* ---------------- add / edit ---------------- */
const ADD_META = {
  note:   { t: 'ملاحظة جديدة', ico: '📝', drop: 'اكتب ملاحظتك', sub: 'عنوان + نص', text: true },
  link:   { t: 'رابط جديد',   ico: '🔗', drop: 'الصق الرابط', sub: 'مع عنوان يوضحه', text: true },
  code:   { t: 'كود جديد',    ico: '💻', drop: 'الصق الكود', sub: 'مع عنوان قصير', text: true },
  secret: { t: 'كلمة سر جديدة', ico: '🔐', drop: 'اكتب كلمة السر', sub: 'تتشفّر قبل الحفظ', text: true },
  image:  { t: 'صورة جديدة',  ico: '🖼️', drop: 'اضغط لاختيار صورة من المعرض', sub: 'أو التقط صورة جديدة', text: false },
  video:  { t: 'فيديو جديد',  ico: '🎬', drop: 'اضغط لاختيار فيديو', sub: 'من المعرض أو الكاميرا', text: false },
  audio:  { t: 'تسجيل صوتي',  ico: '🎙️', drop: 'اضغط لاختيار ملف صوتي', sub: 'أو سجّل الآن', text: false },
  file:   { t: 'ملف جديد',    ico: '📎', drop: 'اضغط لاختيار ملف', sub: 'من ملفات الجوال', text: false }
};
function openAdd(kind) {
  closeSheets();
  S.addKind = kind; S.editId = null; S.pendingFile = null; S.addPickedId = null;
  const m = ADD_META[kind] || ADD_META.note;
  const h = $('#add-h'), di = $('#add-drop-ico'), dt = $('#add-drop-txt'), ds = $('#add-drop-sub');
  if (h) h.textContent = m.t;
  if (di) di.textContent = m.ico;
  if (dt) dt.textContent = m.drop;
  if (ds) ds.textContent = m.sub;
  const box = $('#add-box'); if (box) { box.value = ''; box.hidden = !m.text; box.placeholder = kind === 'link' ? 'https://…' : kind === 'code' ? 'الصق الكود هنا…' : kind === 'secret' ? 'كلمة السر…' : 'اكتب هنا…'; }
  const card = $('#add-card'); if (card) card.hidden = !!m.text;
  const pv = $('#add-preview'); if (pv) { pv.classList.remove('on'); pv.removeAttribute('src'); }
  const chg = $('#add-change');
  if (chg) chg.textContent = { image: 'تغيير الصورة', video: 'تغيير الفيديو', audio: 'تغيير التسجيل', file: 'تغيير الملف', pdf: 'تغيير المستند' }[kind] || 'تغيير';
  const st2 = $('#add-status'); if (st2) { st2.hidden = true; st2.textContent = ''; }
  const ef = $('#e-file');
  if (ef) ef.setAttribute('accept', kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : kind === 'audio' ? 'audio/*' : '*/*');
  const pk = $('#add-picked'); if (pk) pk.hidden = true;
  const nw = $('#add-note-wrap'); if (nw) nw.hidden = true;
  const an = $('#add-note'); if (an) an.value = '';
  const sv = $('#add-save'); if (sv) { sv.hidden = !m.text; sv.textContent = 'أضف الآن'; }
  const st = $('#add-status'); if (st) { st.hidden = true; st.textContent = ''; }
  show('add');
  if (m.text) setTimeout(() => { try { box.focus(); } catch (e) { } }, 250);
}
function openAddSheet(kind) {
  closeSheets();
  S.addKind = kind; S.editId = null; S.pendingFile = null;
  const t = { note: 'ملاحظة جديدة', link: 'رابط جديد', code: 'كود جديد', secret: 'كلمة سر جديدة', file: 'ملف جديد', image: 'صورة جديدة', video: 'فيديو جديد', audio: 'صوت جديد' }[kind];
  $('#edit-title').textContent = t;
  $('#e-title').value = ''; $('#e-body').value = ''; $('#e-url').value = ''; $('#e-tags').value = '';
  $('#e-secret').value = ''; $('#e-hint').value = ''; $('#e-file-name').textContent = 'ما فيه ملف';
  $('#e-url-wrap').hidden = kind !== 'link';
  $('#e-secret-wrap').hidden = kind !== 'secret';
  $('#e-hint-wrap').hidden = kind !== 'secret';
  $('#e-file-wrap').hidden = !['file', 'image', 'video', 'audio'].includes(kind);
  $('#e-body-wrap').hidden = ['link', 'secret'].includes(kind);
  $('#e-body-label').textContent = kind === 'code' ? 'الكود' : 'المحتوى';
  $('#e-file').setAttribute('accept', kind === 'image' ? 'image/*' : kind === 'video' ? 'video/*' : kind === 'audio' ? 'audio/*' : '*/*');
  $('#edit-hint').textContent = ['file', 'image', 'video', 'audio'].includes(kind) ? 'الحد الأقصى للملف ٢ جيجا.' : '';
  openSheet('sheet-edit');
  setTimeout(() => $('#e-title').focus(), 250);
}
async function addCreateRow(row) {
  const id = uuid();
  const full = Object.assign({ id, tags: [], folder_id: S.folderId, body: '' }, row);
  const ins = await rest('items', { method: 'POST', body: full });
  const saved = (ins && ins[0]) || full;
  pushItemFront(saved);
  saveCache(); refreshLists();
  logActivity('إضافة', KIND_NAME[saved.kind] + ': ' + (saved.title || ''));
  return saved;
}
function addPagePicked(f) {
  /* ما نرفع ولا نضيف شي هنا: نعرض المعاينة ونخليه يكتب ملاحظته ويضغط حفظ */
  S.pendingFile = f; S.addPickedId = null;
  const kind = S.addKind;
  const pk = $('#add-picked'), img = $('#add-preview'), nm = $('#add-picked-name'), mt = $('#add-picked-meta');
  if (pk) pk.hidden = false;
  if (nm) nm.textContent = f.name;
  if (mt) mt.textContent = bytes(f.size) + ' · جاهز للحفظ';
  if (img) {
    if (kind === 'image' && f.type && f.type.indexOf('image/') === 0) {
      try { img.src = URL.createObjectURL(f); img.classList.add('on'); } catch (e) { img.classList.remove('on'); }
    } else { img.classList.remove('on'); }
  }
  const nw = $('#add-note-wrap'); if (nw) nw.hidden = false;
  const sv = $('#add-save'); if (sv) { sv.hidden = false; sv.textContent = 'حفظ'; }
  const st = $('#add-status');
  if (st) { st.hidden = false; st.textContent = 'اكتب ملاحظتك (اختياري) وبعدين اضغط حفظ.'; }
  const dt = $('#add-drop-txt'); if (dt) dt.textContent = 'اضغط لتغيير الملف';
  const ds = $('#add-drop-sub'); if (ds) ds.textContent = f.name;
}
function multiWord(kind, n) {
  const one = { image: 'صورة', video: 'مقطع', audio: 'تسجيل', file: 'ملف' }[kind] || 'عنصر';
  if (n === 1) return one;
  if (n === 2) return one + 'ين';
  if (kind === 'image') return 'صور';
  if (kind === 'video') return 'مقاطع';
  if (kind === 'audio') return 'تسجيلات';
  if (kind === 'file') return 'ملفات';
  return 'عناصر';
}
function addPagePickedMany(files) {
  /* كل الأقسام: عدة ملفات مرة وحدة، والملاحظة تنطبق على الكل */
  S.pendingFiles = files; S.pendingFile = files[0]; S.addPickedId = null;
  const pk = $('#add-picked'), img = $('#add-preview'), nm = $('#add-picked-name'), mt = $('#add-picked-meta');
  if (pk) pk.hidden = false;
  if (nm) nm.textContent = files.length + ' ملفات مختارة';
  if (mt) mt.textContent = files.map(function (f) { return f.name; }).slice(0, 3).join('، ') + (files.length > 3 ? ' …' : '');
  if (img) {
    try { img.src = URL.createObjectURL(files[0]); img.classList.add('on'); } catch (e) { img.classList.remove('on'); }
  }
  const nw = $('#add-note-wrap'); if (nw) nw.hidden = false;
  const sv = $('#add-save'); if (sv) { sv.hidden = false; sv.textContent = 'حفظ ' + files.length + ' عناصر'; }
  const st = $('#add-status');
  if (st) { st.hidden = false; st.textContent = 'الملاحظة تنطبق على كل الملفات المختارة (' + files.length + ').'; }
  const dt = $('#add-drop-txt'); if (dt) dt.textContent = 'اضغط لتغيير الملفات';
  const ds = $('#add-drop-sub'); if (ds) ds.textContent = files.length + ' ملفات مختارة';
}
function openEdit(it) {
  S.addKind = it.kind; S.editId = it.id; S.pendingFile = null;
  $('#edit-title').textContent = 'تعديل';
  $('#e-title').value = it.title || '';
  $('#e-body').value = it.body || '';
  $('#e-url').value = it.url || '';
  $('#e-tags').value = (it.tags || []).join(', ');
  $('#e-secret').value = ''; $('#e-hint').value = it.secret_hint || '';
  $('#e-url-wrap').hidden = it.kind !== 'link';
  $('#e-secret-wrap').hidden = it.kind !== 'secret';
  $('#e-hint-wrap').hidden = it.kind !== 'secret';
  $('#e-file-wrap').hidden = !['file', 'image', 'video', 'audio'].includes(it.kind);
  $('#e-body-wrap').hidden = ['link', 'secret'].includes(it.kind);
  $('#e-file-name').textContent = it.file_name ? ('الحالي: ' + it.file_name) : 'ما فيه ملف';
  $('#edit-hint').textContent = it.file_path ? 'لو اخترت ملف جديد، القديم ينحفظ في النسخ السابقة.' : '';
  openSheet('sheet-edit');
}
async function saveItem(ev) {
  ev.preventDefault();
  const kind = S.addKind;
  const title = $('#e-title').value.trim();
  const body = $('#e-body').value;
  const url = $('#e-url').value.trim();
  const tagsEl = $('#e-tags');
  const tags = tagsEl ? tagsEl.value.split(',').map(s => s.trim()).filter(Boolean) : [];
  const remindEl = $('#e-remind');
  /* الحقلان مخفيان: ما نمسح وسوم أو تذكير محفوظ من قبل */
  const remind_at = remindEl && remindEl.value ? new Date(remindEl.value).toISOString() : null;
  const file = S.pendingFile;
  if (!title && !body && !url && !file) { toast('اكتب عنوان أو محتوى'); return; }
  const btn = $('#edit-form button[type=submit]'); btn.disabled = true;
  try {
    if (S.editId) {
      const it = S.items.find(x => x.id === S.editId);
      const patch = { title: title || (it.title || ''), body, url: url || null, tags, secret_hint: $('#e-hint').value.trim() || null };
      if (remind_at) patch.remind_at = remind_at;
      if (patch.remind_at) setTimeout(() => scheduleNoteReminder(Object.assign({}, it, patch)), 300);
      if (kind === 'secret' && $('#e-secret').value) {
        const pass = await askVaultKey(); if (!pass) { btn.disabled = false; return; }
        const enc = await encryptText($('#e-secret').value, pass);
        patch.secret_cipher = enc.c; patch.secret_iv = enc.iv;
      }
      if (file) {
        progress(5, 'جارٍ الرفع…');
        await rest('item_versions', { method: 'POST', body: { item_id: it.id, version: 1, title: it.title, body: it.body, file_path: it.file_path, file_name: it.file_name, file_mime: it.file_mime, file_size: it.file_size } }).catch(() => { });
        const path = await uploadFile(file, it.id, (p) => progress(5 + p * 90, 'جارٍ الرفع… ' + Math.round(p * 100) + '%'));
        patch.file_path = path; patch.file_name = file.name; patch.file_mime = file.type; patch.file_size = file.size;
        progress(null);
      }
      const upd = await rest('items', { method: 'PATCH', filters: 'id=eq.' + it.id, body: patch });
      Object.assign(it, patch, (upd && upd[0]) || {}); saveCache(); refreshLists(); closeSheets(); toast('انحفظ');
    } else {
      const id = uuid();
      let fileFields = {};
      if (file) {
        progress(3, 'جارٍ الرفع…');
        const path = await uploadFile(file, id, (p) => progress(3 + p * 92, 'جارٍ الرفع… ' + Math.round(p * 100) + '%'));
        fileFields = { file_path: path, file_name: file.name, file_mime: file.type, file_size: file.size };
      }
      if (file && isFreshDuplicate(kind, file.name, file.size)) {
        toast('نفس الملف موجود عندك — ما أضفناه مرتين');
        progress(null); btn.disabled = false; closeSheets();
        if (S.kindFilter) { renderRecent(); show('recent', true); }
        return;
      }
      const row = { id, kind, title: title || KIND_NAME[kind], body, url: url || null, tags, folder_id: S.folderId, ...fileFields };
      if (remind_at) row.remind_at = remind_at;
      if (kind === 'secret') {
        if (!$('#e-secret').value) throw new Error('اكتب كلمة السر');
        const pass = await askVaultKey(); if (!pass) { progress(null); btn.disabled = false; return; }
        const enc = await encryptText($('#e-secret').value, pass);
        row.secret_cipher = enc.c; row.secret_iv = enc.iv; row.secret_hint = $('#e-hint').value.trim() || null;
      }
      const ins = await rest('items', { method: 'POST', body: row });
      pushItemFront((ins && ins[0]) || row);
      if (row.remind_at) scheduleNoteReminder(row);
      progress(null); saveCache(); refreshLists(); closeSheets();
      if (S.kindFilter) { renderRecent(); show('recent', true); }
      toast('انحفظ على جهازك');
      logActivity('إضافة', KIND_NAME[kind] + ': ' + (row.title || ''));
    }
  } catch (e) {
    progress(null); toast('ما انحفظ: ' + e.message, 4200);
  } finally { btn.disabled = false; progress(null); }
}
const FOLDER_COLORS = ['#d9b76a', '#33d6b4', '#7aa2ff', '#ff8fa3', '#c9a0ff', '#ffb35c'];
async function newFolder() {
  const name = prompt('اسم المجلد؟');
  if (!name) return;
  const color = FOLDER_COLORS[Math.floor(Math.random() * FOLDER_COLORS.length)];
  try {
    const ins = await rest('folders', { method: 'POST', body: { name, parent_id: S.folderId, color } });
    S.folders.push(ins[0]); saveCache(); renderLibrary(); toast('انشأ المجلد');
  } catch (e) { toast('ما انشأ: ' + e.message); }
}
async function renameFolder(f) {
  const name = prompt('الاسم الجديد؟', f.name); if (!name) return;
  try { await rest('folders', { method: 'PATCH', filters: 'id=eq.' + f.id, body: { name } }); f.name = name; saveCache(); renderLibrary(); }
  catch (e) { toast('ما تغير: ' + e.message); }
}

/* ---------------- crypto (vault secrets + pin) ---------------- */
const TE = new TextEncoder(), TD = new TextDecoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveBits(pass, salt, iters = 210000) {
  const k = await crypto.subtle.importKey('raw', TE.encode(pass), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: TE.encode(salt), iterations: iters, hash: 'SHA-256' }, k, 256);
}
async function aesKey(pass, salt) {
  const bits = await deriveBits(pass, salt);
  return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const vaultSalt = () => 'mymemory-vault-v1:' + (S.user ? S.user.id : 'anon');
async function encryptText(plain, pass) {
  const key = await aesKey(pass, vaultSalt());
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, TE.encode(plain));
  return { c: b64(ct), iv: b64(iv) };
}
async function decryptText(c, iv, pass) {
  const key = await aesKey(pass, vaultSalt());
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, key, unb64(c));
  return TD.decode(pt);
}
async function askVaultKey() {
  if (S.vaultKey) return S.vaultKey;
  return new Promise((resolve) => {
    openSheet('sheet-vaultkey');
    $('#vk-pass').value = '';
    $('#btn-vk-save').onclick = () => { S.vaultKey = $('#vk-pass').value; closeSheets(); resolve(S.vaultKey); };
    $('#btn-vk-cancel').onclick = () => { closeSheets(); resolve(null); };
  });
}

/* ---------------- PIN + biometric + auto-lock ---------------- */
async function setPin(pin) {
  const bits = await deriveBits(pin, 'pin:' + S.user.id, 150000);
  const hash = b64(bits);
  await rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { pin_hash: hash, pin_salt: 'pin:' + S.user.id } });
  S.profile.pin_hash = hash; saveCache(); toast('انحفظ رمز PIN');
}
async function verifyPin(pin) {
  if (!S.profile || !S.profile.pin_hash) return true;
  const bits = await deriveBits(pin, 'pin:' + S.user.id, 150000);
  return b64(bits) === S.profile.pin_hash;
}
function hasLock() { return !!(S.profile && (S.profile.pin_hash || LS.get(cacheKey(S.user.id, 'bio'), null))); }
function lockApp() {
  if (!hasLock()) return;
  if (S.route && S.route !== 'lock') S.lockReturn = S.route;
  S.locked = true; pinBuf = '';
  $('#app').hidden = true;
  show('lock');
  const bio = LS.get(cacheKey(S.user.id, 'bio'), null);
  $('#btn-biometric').hidden = !bio;
  $('#lock-sub').textContent = S.profile.pin_hash ? 'اكتب رمز PIN للمتابعة' : 'افتح بالبصمة';
  $('#pin-pad').style.display = S.profile.pin_hash ? '' : 'none';
  $('#pin-dots').style.display = S.profile.pin_hash ? '' : 'none';
  drawPinDots();
}
let pinBuf = '';
function drawPinDots() {
  const dots = $$('#pin-dots i');
  dots.forEach((d, i) => d.classList.toggle('on', i < pinBuf.length));
}
let pinFails = 0, pinBlockUntil = 0;
async function tryUnlock() {
  if (Date.now() < pinBlockUntil) {
    const left = Math.ceil((pinBlockUntil - Date.now()) / 1000);
    pinBuf = ''; drawPinDots(); toast('انتظر ' + left + ' ثانية');
    return;
  }
  if (await verifyPin(pinBuf)) {
    pinFails = 0; pinBlockUntil = 0;
    S.locked = false; pinBuf = '';
    const back = S.lockReturn || 'home';
    show(back === 'lock' ? 'home' : back); touchActivity();
  } else {
    pinFails++; pinBuf = ''; drawPinDots();
    if (pinFails >= 5) { pinBlockUntil = Date.now() + 30000; pinFails = 0; toast('محاولات كثيرة — انتظر ٣٠ ثانية'); }
    else toast('رمز غلط');
  }
}
function touchActivity() { S.lastActive = Date.now(); }
setInterval(() => {
  if (!S.user || S.locked || !hasLock()) return;
  const mins = Number((S.profile && S.profile.auto_lock_min) || 0);
  if (mins > 0 && Date.now() - S.lastActive > mins * 60000) lockApp();
}, 20000);

async function enrollBiometric() {
  if (!window.PublicKeyCredential) return toast('جهازك ما يدعم البصمة في المتصفح');
  try {
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'ذاكرتي', id: location.hostname },
        user: { id: TE.encode(S.user.id), name: S.user.email || 'user', displayName: (S.profile && S.profile.name) || 'ذاكرتي' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        timeout: 60000
      }
    });
    LS.set(cacheKey(S.user.id, 'bio'), b64(cred.rawId));
    toast('تم تسجيل البصمة');
  } catch (e) { toast('ما تم تسجيل البصمة: ' + e.message); }
}
async function biometricUnlock() {
  const id = LS.get(cacheKey(S.user.id, 'bio'), null); if (!id) return;
  try {
    const allow = [{ type: 'public-key', id: unb64(id) }];
    await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: allow, userVerification: 'required', timeout: 60000 } });
    S.locked = false; const bk = S.lockReturn || 'home'; show(bk === 'lock' ? 'home' : bk); touchActivity();
  } catch (e) { toast('ما فتحت البصمة'); }
}

/* ---------------- settings ---------------- */
function renderSettings() {
  $('#me-name').textContent = (S.profile && S.profile.name) || 'عبدالله مصلح';
  const em = $('#me-email'); if (em) em.textContent = 'بياناتك محفوظة على هذا الجهاز';
  $('#me-avatar').textContent = ((S.profile && S.profile.name) || 'ذ').trim().charAt(0);
  $('#btn-theme').textContent = ((document.documentElement.dataset.theme === 'dark') ? 'داكن' : 'فاتح') + ' ‹';
  $('#sel-lock').value = String((S.profile && S.profile.auto_lock_min) || 0);
  $('#btn-lang').textContent = (S.lang === 'en') ? 'English' : 'العربية';
  $('#btn-pin').textContent = (S.profile && S.profile.pin_hash) ? 'تغيير' : 'إعداد';
  const bioRow = $('#btn-bio');
  if (bioRow) {
    const state = (NATIVE && (() => { try { return window.MMNative.biometricState(); } catch (e) { return 'no'; } })()) || 'no';
    const bioWrap = bioRow.closest('.set-row, .stx-row'); if (bioWrap) bioWrap.hidden = (state === 'no');
    if (state === 'none') bioRow.textContent = 'سجّل بصمتك';
    else if (state === 'ok') bioRow.textContent = (() => { try { return window.MMNative.biometricEnabled(); } catch (e) { return false; } })() ? 'مفعّلة' : 'إعداد';
  }
  $('#app-version').textContent = VERSION;
  const d = DB.load();
  const last = (d.backups || []).slice(-1)[0];
  const lb = $('#last-backup');
  if (lb) lb.textContent = last ? (when(last.created_at) + ' · ' + bytes(last.bytes) + (last.encrypted ? ' · مشفّرة' : '')) : 'ما فيه';
}
async function showDevices() {
  const rows = await rest('devices', { filters: 'user_id=eq.' + S.user.id + '&order=last_seen.desc' }).catch(() => []);
  $('#list-title').textContent = 'الأجهزة والدخول';
  const body = $('#list-body'); body.innerHTML = '';
  (rows || []).forEach(d => body.appendChild(el('div', 'item', `<div class="ico">📱</div><div class="meta"><b>${esc(d.name || 'جهاز')}</b><span>آخر ظهور ${when(d.last_seen)}</span></div>`)));
  if (!rows || !rows.length) body.appendChild(el('div', 'empty', 'ما فيه أجهزة مسجلة.'));
  openSheet('sheet-list');
}
async function showActivity() {
  const rows = await rest('activity', { filters: 'user_id=eq.' + S.user.id + '&order=created_at.desc&limit=50' }).catch(() => []);
  $('#list-title').textContent = 'سجل النشاط';
  const body = $('#list-body'); body.innerHTML = '';
  (rows || []).forEach(a => body.appendChild(el('div', 'item', `<div class="ico">•</div><div class="meta"><b>${esc(a.action)}</b><span>${esc(a.detail || '')} · ${when(a.created_at)}</span></div>`)));
  if (!rows || !rows.length) body.appendChild(el('div', 'empty', 'ما فيه نشاط بعد.'));
  openSheet('sheet-list');
}

/* ---------------- zip (store) ---------------- */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipBuild(files) {
  const parts = [], central = []; let offset = 0;
  for (const f of files) {
    const nameBuf = TE.encode(f.name), data = f.data, crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0, true); local.setUint16(8, 0, true);
    local.setUint16(10, 0, true); local.setUint16(12, 0, true); local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, nameBuf.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), nameBuf, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0, true); cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true); cd.setUint16(14, 0, true); cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBuf.length, true); cd.setUint16(30, 0, true); cd.setUint16(32, 0, true); cd.setUint16(34, 0, true); cd.setUint16(36, 0, true);
    cd.setUint32(38, 0, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(4, 0, true); end.setUint16(6, 0, true);
  end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true); end.setUint16(20, 0, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
async function zipRead(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error('ملف ZIP غير صالح');
  const count = dv.getUint16(eocd + 10, true), cdOff = dv.getUint32(eocd + 16, true);
  let p = cdOff; const out = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), cmtLen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = TD.decode(u8.slice(p + 46, p + 46 + nameLen));
    const lnameLen = dv.getUint16(lho + 26, true), lextraLen = dv.getUint16(lho + 28, true);
    const dataStart = lho + 30 + lnameLen + lextraLen;
    const raw = u8.slice(dataStart, dataStart + csize);
    let data = raw;
    if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const blob = await new Response(new Blob([raw]).stream().pipeThrough(ds)).arrayBuffer();
      data = new Uint8Array(blob);
    }
    out.push({ name, data });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return out;
}

/* ---------------- backup file / restore (this is the whole backup story) ---------------- */
async function startRestoreFlow() {
  if (NATIVE) { progress(2, 'نفتح الملف…'); try { window.MMNative.chooseBackupFile(); } catch (e) { progress(null); toast(e.message); } return; }
  const inp = document.createElement('input'); inp.type = 'file';
  inp.onchange = () => pickRestore(inp.files[0]); inp.click();
}
const BACKUP_NAME = 'عبدالله مصلح.mmbackup';
const ENC_MAGIC = 'MMENC1';

function askPass(title, hint, okLabel, emptyOk) {
  return new Promise((resolve) => {
    $('#pass-title').textContent = title;
    $('#pass-hint').textContent = hint || '';
    $('#btn-pass-ok').textContent = okLabel || 'متابعة';
    $('#pass-input').value = '';
    openSheet('sheet-pass');
    $('#btn-pass-ok').onclick = () => { const v = $('#pass-input').value; if (!v && !emptyOk) { toast('اكتب كلمة السر'); return; } closeSheets(); resolve(v); };
    $('#btn-pass-cancel').onclick = () => { closeSheets(); resolve(null); };
  });
}

async function buildBackup() {
  const d = DB.load();
  const files = [], fileMap = {};
  for (const it of d.items) {
    if (!it.file_path) continue;
    if (Number(it.file_size || 0) > 300 * 1024 * 1024) { console.log('SKIP_BIG ' + it.id + ' ' + it.file_size); continue; }
    const b = await fileBlob(it.file_path);
    if (!b) continue;
    const entry = 'files/' + it.id + '__' + safeName(it.file_name || 'file');
    files.push({ name: entry, data: new Uint8Array(await b.arrayBuffer()) });
    fileMap[it.file_path] = entry;
  }
  const payload = {
    app: 'mymemory', format: 2, exported_at: nowISO(),
    profile: d.profile, folders: d.folders, items: d.items,
    item_versions: d.item_versions || [], fileMap
  };
  files.unshift({ name: 'data.json', data: TE.encode(JSON.stringify(payload)) });
  return { blob: zipBuild(files), items: d.items.length, files: files.length - 1 };
}
async function encryptBackup(zipBlob, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await aesKey(password, 'backup:' + b64(salt));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await zipBlob.arrayBuffer());
  return new Blob([TE.encode(ENC_MAGIC), salt, iv, new Uint8Array(ct)], { type: 'application/octet-stream' });
}
function isEncrypted(buf) {
  return new TextDecoder().decode(new Uint8Array(buf).slice(0, ENC_MAGIC.length)) === ENC_MAGIC;
}
async function decryptBackup(buf, password) {
  const u8 = new Uint8Array(buf);
  const salt = u8.slice(6, 22), iv = u8.slice(22, 34), ct = u8.slice(34);
  const key = await aesKey(password, 'backup:' + b64(salt));
  try { return await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ct); }
  catch (e) { throw new Error('كلمة السر غلط — أو الملف تالف'); }
}

async function exportBackup(password) {
  try {
    progress(4, 'نجهز النسخة…');
    const built = await buildBackup();
    progress(75, 'نجمع الملف…');
    let blob = built.blob;
    if (password) { progress(82, 'نشفّر النسخة…'); blob = await encryptBackup(built.blob, password); }
    progress(92, 'ننزّل الملف…');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = BACKUP_NAME;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    const d = DB.load();
    (d.backups = d.backups || []).push({ id: uuid(), created_at: nowISO(), items_count: built.items, files_count: built.files, bytes: blob.size, encrypted: !!password });
    if (d.backups.length > 20) d.backups = d.backups.slice(-20);
    const sb = $('#btn-share-backup'); if (sb) sb.hidden = false;
    scheduleBackupNudge();
    DB.flush();
    progress(null);
    toast('نزلت النسخة «' + BACKUP_NAME + '» — ' + bytes(blob.size) + (password ? ' ومشفّرة' : ''), 7000);
    logActivity('نسخة احتياطية', bytes(blob.size) + (password ? ' مشفّرة' : ''));
  } catch (e) { progress(null); toast('ما تمت النسخة: ' + e.message, 6000); }
}

async function restoreFromFile(file, password) {
  try {
    progress(5, 'نقرأ الملف…');
    let buf = await file.arrayBuffer();
    if (isEncrypted(buf)) {
      let pass = password;
      while (!pass) {
        pass = await askPass('النسخة مشفّرة', 'اكتب كلمة السر اللي حطيتها وقت النسخ. لو نسيتها ما نقدر نفتح الملف.', 'استعادة');
        if (pass == null) { progress(null); return; }
      }
      progress(15, 'نفك التشفير…');
      buf = await decryptBackup(buf, pass);
    }
    const entries = await zipRead(buf);
    const dataEntry = entries.find(e => e.name === 'data.json');
    if (!dataEntry) throw new Error('الملف مو نسخة ذاكرتي');
    const data = JSON.parse(TD.decode(dataEntry.data));
    if (data.app !== 'mymemory') throw new Error('الملف مو نسخة ذاكرتي');
    const items = data.items || [], folders = data.folders || [], vers = data.item_versions || [];
    const fileMap = data.fileMap || {};
    const byName = {}; entries.filter(e => e.name.indexOf('files/') === 0).forEach(e => { byName[e.name] = e.data; });
    progress(35, 'نستعيد الملفات…');
    let nf = 0, missing = 0;
    for (const it of items) {
      if (!it.file_path) continue;
      const entry = fileMap[it.file_path];
      const arr = entry ? byName[entry] : null;
      if (!arr) { missing++; continue; }
      const b = new Blob([arr], { type: it.file_mime || 'application/octet-stream' });
      await IDB.put(it.file_path, { blob: b, name: it.file_name || 'file', mime: it.file_mime || 'application/octet-stream', size: arr.length });
      nf++;
    }
    progress(80, 'نركّب البيانات…');
    const d = DB.load();
    if (data.profile && data.profile.name) d.profile = Object.assign({}, d.profile, data.profile, { id: UID });
    d.folders = folders; d.items = items; d.item_versions = vers; d.saved_at = nowISO();
    DB.flush();
    await loadAll(); refreshLists(); renderSettings();
    progress(null);
    toast('رجعت نسختك: ' + items.length + ' عنصر و' + nf + ' ملف' + (missing ? ' (ناقص ' + missing + ' ملف)' : ''), 7000);
    logActivity('استعادة نسخة', items.length + ' عنصر');
  } catch (e) { progress(null); toast('ما تمت الاستعادة: ' + e.message, 7000); }
}

async function pickRestore(file) {
  if (!file) return;
  try {
    const head = await file.slice(0, 6).arrayBuffer();
    if (!isEncrypted(head)) {
      if (!confirm('الاستعادة تستبدل كل اللي على هذا الجهاز ببيانات النسخة. نكمل؟')) return;
    }
    await restoreFromFile(file, null);
  } catch (e) { toast('ما قدرنا نقرأ الملف: ' + e.message, 6000); }
}

/* one-time import of anything saved in the cloud before this version */
async function cloudImport(email, pass) {
  try {
    progress(6, 'ندخل على السحابة…');
    const auth = await cloudApi('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password: pass } });
    CLOUD.session = { access_token: auth.access_token };
    const uid = auth.user.id;
    progress(18, 'نجيب البيانات…');
    const prof = await cloudRest('profiles', 'select=*&id=eq.' + uid).catch(() => []);
    const folders = await cloudRest('folders', 'select=*&user_id=eq.' + uid);
    const items = await cloudRest('items', 'select=*&user_id=eq.' + uid + '&order=created_at.desc&limit=2000');
    const vers = await cloudRest('item_versions', 'select=*&user_id=eq.' + uid).catch(() => []);
    const d = DB.load();
    const merge = (target, rows) => {
      (rows || []).forEach(r => {
        const i = target.findIndex(x => x.id === r.id);
        if (i >= 0) target[i] = Object.assign({}, target[i], r); else target.push(r);
      });
    };
    merge(d.folders, folders); merge(d.items, items); merge(d.item_versions, vers);
    if (prof && prof[0] && prof[0].name) d.profile.name = prof[0].name;
    const withFiles = (items || []).filter(i => i.file_path);
    let nf = 0;
    for (let i = 0; i < withFiles.length; i++) {
      const it = withFiles[i];
      progress(30 + (i / Math.max(1, withFiles.length)) * 60, 'ننزّل الملفات… ' + (i + 1) + '/' + withFiles.length);
      try {
        const s = await cloudApi('/storage/v1/object/sign/vault/' + it.file_path, { method: 'POST', body: { expiresIn: 600 } });
        const res = await fetch(CLOUD.url + '/storage/v1' + s.signedURL);
        if (!res.ok) continue;
        const b = await res.blob();
        await IDB.put(it.file_path, { blob: b, name: it.file_name || 'file', mime: it.file_mime || b.type, size: b.size });
        nf++;
      } catch (e) { }
    }
    DB.flush();
    await loadAll(); refreshLists(); renderSettings();
    progress(null);
    toast('انستوردت ' + (items || []).length + ' عنصر و' + nf + ' ملف. سوِّ نسخة احتياطية الحين', 8000);
    logActivity('استيراد من السحابة', (items || []).length + ' عنصر');
  } catch (e) { progress(null); toast('ما تم الاستيراد: ' + e.message, 7000); }
}

/* ---------------- OAuth hash handling (no provider enabled) ---------------- */
function parseAuthHash() {
  if (!location.hash || location.hash.length < 2) return null;
  const h = new URLSearchParams(location.hash.slice(1));
  const err = h.get('error_description') || h.get('error');
  if (err) { history.replaceState(null, '', location.pathname + location.search); return { error: decodeURIComponent(err.replace(/\+/g, ' ')) }; }
  const at = h.get('access_token'), rt = h.get('refresh_token');
  if (!at) return null;
  const expires = Number(h.get('expires_in') || 3600);
  history.replaceState(null, '', location.pathname + location.search);
  return { access_token: at, refresh_token: rt, expires_at: Date.now() + expires * 1000, user: { id: h.get('provider_token') ? null : null, email: null } };
}

/* ---------------- wiring ---------------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', t === 'dark' ? '#0a1122' : '#ffffff');
  LS.set('mm_theme', t);
}
const CHANGELOG = {
  '3.7.1': [
    'زر الإضافة الدائري يختفي أثناء البحث حتى ما يغطي لوحة المفاتيح'
  ],
  '3.7.0': [
    'شلنا شريط الأزرار العلوي — البحث صار جنب القائمة في الرأس',
    'زر إضافة دائري ثابت تحت، و«الرئيسية / الحديثة / المجلدات» صارت في القائمة',
    'زر «مشاركة» في الملفات يفتح ورقة المشاركة في أندرويد (درايف، واتساب، جوال ثاني)',
    'تنقّل موحّد: زر رجوع في رأس كل شاشة، وضغط العنوان يرجّعك للرئيسية، وحركة انتقال ناعمة بين الشاشات'
  ],
  '3.6.9': [
    '«تنظيف المساحة» ما يعرض ملفات التطبيق الداخلية — كان ممكن تحذف ملف يكسر النسخ التلقائي',
    '«اللغة» في الإعدادات بخط عربي بس'
  ],
  '3.6.8': [
    'قراءة الأرقام العربية داخل الصور صارت صحيحة (كانت تنعكس: ١٠ تُقرأ ٠١)',
    'الضغط على اسم «ذاكرتي» في القائمة يفتح صفحة «من أنا» الجديدة بصورتك'
  ],
  '3.6.7': [
    'النسخة التلقائية الأسبوعية صارت تحمل حسابك: ما ترجع إلا على نفس الحساب',
    'لو حاولت تستعيد نسخة حساب ثاني تطلع لك رسالة بتلميح إيميلها، وما ينكتب ولا ملف عندك',
    'النسخ القديمة اللي ما فيها حساب ترجع عادي'
  ],
  '3.6.6': [
    'الحساب صار إلزامي: ما فيه «تخطي» — تنشئ حساب أو تدخل بحسابك، وبياناتك القديمة تبقى زي ما هي',
    'النسخة الاحتياطية ترجع لحسابها بس: لو حاولت تستعيد نسخة حساب ثاني، يطلع لك تنبيه بتلميح لإيميل صاحبها',
    'شريط أدوات علوي: الرئيسية والحديثة والمجلدات والنسخ والبحث والإضافة في صف واحد تحت الهيدر',
    'شعار «ذاكرتي» داخل الدائرة، وصفحة «من أنا» كاملة',
    'تصوير ورقة وتحويلها PDF مباشرة من التطبيق',
    'القراءة على جهازك فقط — بدون إنترنت وبدون أي تكلفة'
  ],
  '3.6.5': [
    'زر «الحساب» في الإعدادات: يفتح شاشة الحساب وتعدّل اسمك ولقبك وبريدك في أي وقت',
    '«تسجيل الخروج» صار يشتغل: يرجّعك لشاشة الترحيب وبياناتك تبقى مكانها',
    '«تخطي الآن» ما يمسح حساب موجود'
  ],
  '3.6.4': [
    'شاشة ترحيب جديدة: إنشاء حساب باسمك الأول واللقب وبريدك، أو «لدي حساب» بالبريد',
    'الحساب محلي في جوالك، وبياناتك القديمة تبقى زي ما هي',
    'الشريط السفلي صار كرت عائم أنيق، والتبويب المفتوح في حبّة نعناعية',
    'نسخة احتياطية تلقائية كل أسبوع بدون ما تضغط',
    'تنزل في مجلد Download/ذاكرتي-نسخ، ونحتفظ بآخر نسختين بس',
    'بدون كلمة سر — عشان تنفتح لو ضاع الجوال (خذها برا الجوال)',
    'زر «النسخ الآن» لو تبي نسخة على طول، وتقدر تقفل التلقائية من شاشة النسخ الاحتياطي'
  ],
  '3.6.3': [
    'قائمة جديدة بمربعات مرتبة، وكل زر تحت اسمه سطر يوضح وش يسوي',
    'رأس القائمة بتصميم جديد: شعار ذاكرتي، الاسم، والشعار تحته، وأزرار المظهر والإغلاق',
    '«سجل التغييرات» فوق زر التحديث: كل جديد في هذي النسخة',
    'اضغط على اسم «ذاكرتي» فوق يطلع لك «من أنا»',
    'رقم النسخة الحين يطلع صح من التطبيق نفسه (كان 2.4.0 ثابت)',
    'مساحة أسفل الشاشة صارت مضبوطة على الجوالات الطويلة'
  ]
};
function renderChangelog() {
  const box = $('#menu-log'); if (!box) return;
  const keys = Object.keys(CHANGELOG).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const pick = CHANGELOG[VERSION] || CHANGELOG[keys[0]] || [];
  box.innerHTML = '';
  pick.forEach(t => { const li = document.createElement('li'); li.textContent = t; box.appendChild(li); });
}

/* ---------------- شجرة Download/ذاكرتي: نسخ مقروءة لكل قسم ---------------- */
const TREE_SECTION = { image: 'الصور', note: 'النصوص', video: 'الفيديوهات', file: 'الملفات', link: 'الروابط', audio: 'التسجيلات', pdf: 'المستندات', doc: 'المستندات', code: 'النصوص' };
function blobToB64(blob) {
  return new Promise((res) => {
    try { const r = new FileReader(); r.onload = () => res(String(r.result || '').split(',')[1] || ''); r.onerror = () => res(''); r.readAsDataURL(blob); }
    catch (e) { res(''); }
  });
}
async function exportTreeNow() {
  if (!NATIVE || !window.MMNative || !window.MMNative.exportTree) return { ok: 0, fail: 0, skipped: 'no-native' };
  const out = [];
  const list = (S.items || []).filter(i => !i.deleted_at);
  for (const it of list) {
    if (it.kind === 'secret' || it.locked || it.secret) continue;   // المقفّل/المشفّر ما يطلع مكشوف
    const sec = TREE_SECTION[it.kind] || 'ملفات';
    const base = (it.title || it.file_name || ('عنصر-' + it.id)).replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
    const note = (it.title ? it.title + '\n\n' : '') + (it.kind === 'link' ? (it.url || '') : (it.body || ''));
    if (it.file_path && it.file_name) {
      /* نفس مصدر العرض: نسخة التطبيق الداخلية أولًا (getAppFile/flatName)، وبعدها IndexedDB، وأخيرًا base64 */
      out.push({ section: sec, name: it.file_name, srcApp: flatName(it.file_path), text: note });
    } else out.push({ section: sec, name: base + '.txt', text: note });
  }
  try { return JSON.parse(window.MMNative.exportTree(JSON.stringify(out)) || '{}'); } catch (e) { return { ok: 0, fail: 0 }; }
}

function renderAutoBackup() {
  const btn = $('#btn-auto-bk'); if (!btn) return;
  if (!NATIVE) { btn.textContent = 'في التطبيق فقط'; btn.disabled = true; return; }
  let info = {};
  try { info = JSON.parse(window.MMNative.autoBackupInfo()); } catch (e) { }
  btn.textContent = info.enabled ? 'شغالة' : 'مقفلة';
  btn.classList.toggle('chip-on', !!info.enabled);
  const nowBtn = $('#btn-auto-bk-now'); if (nowBtn) nowBtn.hidden = !info.enabled;
  const tr = $('#btn-tree-restore');
  if (tr) tr.onclick = async () => {
    if (!window.MMNative || !window.MMNative.restoreTree) return;
    try {
      toast('نقرأ المجلد…', 2500);
      const res = JSON.parse(window.MMNative.restoreTree('skip'));
      const items = res.items || [];
      let added = 0, skipped = 0, missing = 0;
      for (const it of items) {
        try {
          const miss = !!it.file_missing;
          if (miss) missing++;
          const body = miss
            ? ((it.body ? it.body + '\n\n' : '') + 'الملف غير موجود (انحفظ العنصر بدون ملفه)')
            : (it.body || '');
          await addCreateRow({ id: uuid(), kind: it.kind, title: it.title || '', body: body, url: it.url || null,
            tags: [], folder_id: null, file_path: it.file_path || null, file_name: it.file_name || null,
            file_mime: it.file_mime || null, file_size: it.file_size || 0 });
          added++;
        } catch (e) { skipped++; }
      }
      refreshLists();
      let msg = 'رجعت ' + added + ' من ' + items.length;
      if (missing) msg += ' · ' + missing + ' بدون ملف';
      if (skipped) msg += ' · تخطّينا ' + skipped;
      toast(msg, 4500);
    } catch (e) { toast('ما قدرنا نستعيد: ' + e.message, 4000); }
  };
  const box = $('#auto-bk-info');
  if (box) {
    const n = Number(info.count || 0);
    let line = 'نسخة تلقائية كل ١٢ ساعة (١٢ الظهر و١٢ الليل)، والمجلد يبقى لو حذفت التطبيق.';
    if (info.last) {
      const d = new Date(Number(info.last));
      line = 'آخر نسخة تلقائية: ' + d.toLocaleDateString('ar') + ' · ' + n + ' ملف في المجلد.';
    }
    box.textContent = line;
  }
}

function wire() {
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      const dest = go.dataset.go;
      if (dest === 'welcome') show('welcome');
      else if (dest === 'settings') show('settings');
      else if (dest === 'library') show('library');
      else if (dest === 'trash') show('trash');
      return;
    }
    const tab = e.target.closest('[data-tab]');
    if (tab) { show(tab.dataset.tab);
      syncBottomNav();
      return; }
    const add = e.target.closest('[data-add]');
    if (add) { openAdd(add.dataset.add); return; }
  });
  $('#btn-add').onclick = () => openSheet('sheet-add');
  const addTop = $('#btn-add-top'); if (addTop) addTop.onclick = () => openSheet('sheet-add');
  const fabBtn = $('#btn-add-fab'); if (fabBtn) fabBtn.onclick = () => openSheet('sheet-add');
  const hdrSearch = $('#btn-search-hdr');
  if (hdrSearch) hdrSearch.onclick = openSearch;
  /* شريط التنقّل السفلي */
  const vaultBtn = document.querySelector('.bn[data-vault]');
  if (vaultBtn) vaultBtn.onclick = () => { S.kindFilter = 'secret'; S.query = ''; show('recent'); };
  const abk2 = $('#btn-auto-bk-2');
  if (abk2) abk2.onclick = () => {
    /* مفتاح الرئيسية: يقلب الحالة، يحدّث شكله فورًا، ويوقف/يشغّل الجدول فعليًا */
    try {
      const on = !window.MMNative.autoBackupEnabled();
      window.MMNative.setAutoBackup(on);
      abk2.classList.toggle('on', on);
      abk2.setAttribute('aria-pressed', on ? 'true' : 'false');
      toast(on ? 'النسخة التلقائية شغالة — كل ١٢ ساعة' : 'وقفت النسخة التلقائية', 2600);
      renderAutoBackup();
    } catch (e) { toast('ما تغيّر', 2600); }
  };
  const searchTop = $('#btn-search-top');
  if (searchTop) searchTop.onclick = () => {
    const sb = $('.searchbar.home-search'); if (!sb) return;
    const open = sb.classList.toggle('on');
    if (open) $('#search').focus();
  };
  const btnMenu = $('#btn-menu'); if (btnMenu) btnMenu.onclick = () => show('menu');
  const stBack = $('#btn-settings-back'); if (stBack) stBack.onclick = () => show('menu');
  const dbd2 = document.getElementById('drawer-backdrop');
  if (dbd2) dbd2.onclick = () => show(S.route === 'menu' ? 'home' : S.route);
  const btnSearch = $('#btn-search');
  if (btnSearch) btnSearch.onclick = () => {
    S.searchOpen = true; S.query = ''; S.kindFilter = null;
    show('recent');
    setTimeout(() => {
      const sb = $('.searchbar.home-search'); if (sb) sb.classList.add('on');
      const si = $('#search'); if (si) { try { si.focus(); } catch (err) { } }
    }, 180);
  };
  const mSearch = $('#menu-search');
  if (mSearch) mSearch.onclick = () => { S.query = ''; show('recent'); setTimeout(() => { const si = $('#search'); if (si) { try { si.focus(); } catch (e) { } } }, 200); };
  const addHero = $('#add-hero'); if (addHero) addHero.onclick = () => openSheet('sheet-add');
  const mReset = $('#menu-reset-order'); if (mReset) mReset.onclick = () => { resetCardOrder(); show('home'); };
  const mVault = $('#menu-vault'); if (mVault) mVault.onclick = () => { S.kindFilter = 'secret'; show('recent'); };
  const mStore = $('#menu-storage');
  if (mStore) mStore.onclick = () => {
    const line = $('#menu-storage-line');
    toast(line && line.textContent ? line.textContent : 'ما قدرت أقرأ مساحة الجهاز', 4000);
  };
  const setMenuRow = $('#settings-menu-row'); if (setMenuRow) setMenuRow.onclick = () => show('menu');
  const aboutTog = $('#mm-about-toggle');
  if (aboutTog) aboutTog.onclick = () => {
    const body = $('#mm-about-body'), car = $('#mm-about-caret');
    const open = body ? body.hidden : false;
    if (body) body.hidden = !open;
    aboutTog.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (car) car.textContent = open ? '⌃' : '⌄';
  };
  const hmAv = $('#hm-avatar'); if (hmAv) hmAv.onclick = () => show('aboutme');
  const hmGr = document.querySelector('.hm-greet'); if (hmGr) { hmGr.style.cursor = 'pointer'; hmGr.onclick = () => show('home'); }
  document.querySelectorAll('.am-acc-head').forEach(hd => hd.onclick = () => {
    const acc = hd.parentElement, body = acc.querySelector('.am-acc-body'), car = acc.querySelector('.am-caret');
    const on = body.classList.toggle('on'); if (car) car.textContent = on ? '⌃' : '⌄';
  });
  const amShare = $('#am-share');
  if (amShare) amShare.onclick = async () => {
    const url = 'https://github.com/abdullah713707297-hub/abdullah713707297-hub.github.io/releases/download/apk/mymemory.apk';
    const txt = 'حمّل تطبيق ذاكرتي: ' + url;
    if (navigator.share) {
      try { await navigator.share({ title: 'ذاكرتي', text: 'حمّل تطبيق ذاكرتي', url }); return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    try {
      await navigator.clipboard.writeText(txt);
      toast('انسخ الرابط: ' + url, 6000);
    } catch (e) {
      try { window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank'); } catch (e2) { toast(url, 6000); }
    }
  };
  $('#btn-voice').onclick = () => toggleVoice();
  $('#btn-camera').onclick = () => { closeSheets(); shootPhoto(); };
  $('#btn-share-backup').onclick = () => {
    if (!NATIVE) { toast('المشاركة تشتغل في تطبيق الجوال', 3000); return; }
    try { window.MMNative.shareLastBackup(); } catch (e) { toast('ما قدرنا نفتح المشاركة', 3000); }
  };
  $('#btn-bell').onclick = () => {
    if (reminderDue()) { toast('ما سويت نسخة احتياطية من فترة — خلنا نسويها الحين', 4000); $('#bk-pass').value = ''; $('#bk-q').value = ''; $('#bk-a').value = ''; openSheet('sheet-backup'); }
    else { const d = DB.load(); const last = (d.backups || []).slice(-1)[0]; toast('آخر نسخة: ' + when(last.created_at), 3500); }
  };
  $('#menu-clean').onclick = () => show('clean');
  const mTags = $('#menu-tags'); if (mTags) mTags.onclick = () => show('library');
  $('#btn-check-update').onclick = () => checkUpdate(true);
  $('#sheet-backdrop').onclick = closeSheets;

  $('#edit-form').addEventListener('submit', saveItem);
  $('#btn-edit-cancel').onclick = closeSheets;
  $('#btn-pick-file').onclick = () => $('#e-file').click();
  $('#e-file').onchange = () => {
    const list = Array.from($('#e-file').files || []);
    if (!list.length) return;
    const f = list[0];
    if (f.size > MAX_FILE) { toast('الملف أكبر من ٢ جيجا'); $('#e-file').value = ''; return; }
    const multiKind = ['image', 'video', 'file', 'audio'].includes(S.addKind);
    if (S.route === 'add' && multiKind && list.length > 1) { addPagePickedMany(list); return; }
    S.pendingFiles = null;
    S.pendingFile = f; $('#e-file-name').textContent = f.name + ' · ' + bytes(f.size);
    if (S.route === 'add') addPagePicked(f);
  };
  /* ===== صفحة الإضافة الموحّدة ===== */
  const addSheetClose = $('#add-sheet-close'); if (addSheetClose) addSheetClose.onclick = closeSheets;
  const addDrop = $('#add-drop');
  if (addDrop) addDrop.onclick = () => {
    const m = ADD_META[S.addKind] || ADD_META.note;
    if (m.text) { const b = $('#add-box'); if (b) b.focus(); return; }
    $('#e-file').click();
  };
  const addBack = $('#add-back'); if (addBack) addBack.onclick = () => { S.addPickedId = null; show('home'); };
  const addChange = $('#add-change');
  if (addChange) addChange.onclick = (ev) => { ev.stopPropagation(); const f = $('#e-file'); if (f) f.click(); };
  const phxBack = $('#phx-back'); if (phxBack) phxBack.onclick = () => { S.kindFilter = null; S.query = ''; show('home'); };
  const phxMore = $('#phx-more'); if (phxMore) phxMore.onclick = () => openSheet('sheet-sec');
  const secSortCancel = $('#sec-sort-cancel'); if (secSortCancel) secSortCancel.onclick = closeSheets;
  $$('#sheet-sec input[name="secsort"]').forEach(r => {
    if ((S.secSort || 'new') === r.value) r.checked = true;
    r.onchange = () => { S.secSort = r.value; closeSheets(); renderRecent(); };
  });
  const addSave = $('#add-save');
  if (addSave) addSave.onclick = async () => {
    const box = $('#add-box'); const v = (box && box.value || '').trim();
    if (S.pendingFiles && S.pendingFiles.length > 1) {
      const noteEl = $('#add-note');
      const nv = (noteEl && noteEl.value || '').trim();
      const list = S.pendingFiles.slice();
      addSave.disabled = true;
      let done = 0;
      try {
        for (let i = 0; i < list.length; i++) {
          const f = list[i];
          progress(2, 'جارٍ حفظ ' + (i + 1) + ' من ' + list.length + '…');
          const fid = uuid();
          const path = await uploadFile(f, fid, function (p) {
            progress(2 + ((i + p) / list.length) * 95, 'جارٍ حفظ ' + (i + 1) + ' من ' + list.length + '… ' + Math.round(p * 100) + '%');
          });
          await addCreateRow({ id: fid, kind: S.addKind, title: f.name, body: nv, tags: [], folder_id: S.folderId,
            file_path: path, file_name: f.name, file_mime: f.type, file_size: f.size });
          done++;
        }
        progress(null);
        toast('انضافت ' + done + ' ' + multiWord(S.addKind, done));
        S.pendingFiles = null; S.pendingFile = null; S.addPickedId = null;
        show('home');
      } catch (e) {
        progress(null);
        toast('انحفظ ' + done + ' من ' + list.length + ' — ' + e.message, 4500);
      } finally { addSave.disabled = false; }
      return;
    }
    const pf = S.pendingFile;
    if (pf) {
      const noteEl = $('#add-note');
      const nv = (noteEl && noteEl.value || '').trim();
      addSave.disabled = true;
      try {
        progress(3, 'جارٍ الرفع…');
        const fid = uuid();
        const path = await uploadFile(pf, fid, (p) => progress(3 + p * 92, 'جارٍ الرفع… ' + Math.round(p * 100) + '%'));
        await addCreateRow({ id: fid, kind: S.addKind, title: pf.name, body: nv, tags: [], folder_id: S.folderId,
          file_path: path, file_name: pf.name, file_mime: pf.type, file_size: pf.size });
        progress(null);
        S.pendingFile = null; S.addPickedId = null;
        show('home');
      } catch (e) { progress(null); toast('ما انحفظ الملف: ' + e.message, 4200); }
      finally { addSave.disabled = false; }
      return;
    }
    if (!v) { toast('اكتب شي أول'); return; }
    const kind = S.addKind;
    addSave.disabled = true;
    try {
      if (kind === 'secret') {
        const pass = await askVaultKey(); if (!pass) return;
        const enc = await encryptText(v, pass);
        await addCreateRow({ kind, title: 'كلمة سر', body: '', secret_cipher: enc.c, secret_iv: enc.iv, secret_hint: null });
      } else if (kind === 'link') {
        await addCreateRow({ kind, title: v.replace(/^https?:\/\//, '').slice(0, 60), body: '', url: v });
      } else if (kind === 'code') {
        await addCreateRow({ kind, title: 'كود', body: v });
      } else {
        await addCreateRow({ kind, title: v.split('\n')[0].slice(0, 60) || 'ملاحظة', body: v });
      }
      S.addPickedId = null;
      show('home');
    } catch (e) { toast('ما انحفظ: ' + e.message, 4200); }
    finally { addSave.disabled = false; }
  };
  const addNote = $('#add-note');
  if (addNote) addNote.onblur = async () => {
    const id = S.addPickedId; if (!id) return;
    const note = addNote.value.trim();
    const it = S.items.find(x => x.id === id); if (!it) return;
    if ((it.body || '') === note) return;
    try {
      await rest('items', { method: 'PATCH', filters: 'id=eq.' + id, body: { body: note } });
      it.body = note; saveCache(); refreshLists();
      const st = $('#add-status'); if (st) { st.hidden = false; st.textContent = 'انحفظت الملاحظة'; }
    } catch (e) { toast('ما انحفظت الملاحظة: ' + e.message); }
  };
  $('#btn-new-folder').onclick = newFolder;
  $('#sort').onchange = (e) => { S.sort = e.target.value; renderLibrary(); };
  $('#btn-empty-trash').onclick = emptyTrash;
  document.querySelectorAll('.hm-chips .chip-f').forEach(ch => {
    ch.onclick = () => {
      document.querySelectorAll('.hm-chips .chip-f').forEach(x => x.classList.toggle('on', x === ch));
      const v = ch.dataset.chip;
      S.query = '';
      if (v === 'image' || v === 'file') S.kindFilter = v; else S.kindFilter = null;
      show('recent');
    };
  });
  $('#search').addEventListener('input', (e) => {
    S.query = e.target.value.trim();
    $('#btn-clear-search').hidden = !S.query;
    if (!S.query) { renderRecent(); return; }
    const q = S.query.toLowerCase();
    const hits = activeItems().filter(i =>
      (i.title || '').toLowerCase().includes(q) || (i.body || '').toLowerCase().includes(q) ||
      (i.url || '').toLowerCase().includes(q) || (i.file_name || '').toLowerCase().includes(q) ||
      (i.tags || []).join(' ').toLowerCase().includes(q) || (i.secret_hint || '').toLowerCase().includes(q));
    S.route = 'recent';
    $$('.tab').forEach(s => { s.hidden = s.dataset.screen !== 'recent'; });
    renderRecent();
  });
  $('#btn-clear-search').onclick = () => { S.query = ''; $('#search').value = ''; $('#btn-clear-search').hidden = true; renderRecent(); };
  const bs = $('#btn-scan'); if (bs) bs.onclick = () => startScan();
  const sm = $('#scan-more'); if (sm) sm.onclick = () => window.MMNative.takePhotoNow();
  const sd = $('#scan-done'); if (sd) sd.onclick = () => finishScan();
  const sc = $('#scan-cancel'); if (sc) sc.onclick = () => cancelScan();
  $('#btn-lang').onclick = () => toggleLang();
  $('#btn-theme').onclick = async () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(t); renderSettings();
    try { await rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { theme: t } }); S.profile.theme = t; saveCache(); } catch { }
  };
  const toggleTheme = async () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    applyTheme(t); try { renderSettings(); } catch (e) { }
    try { await rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { theme: t } }); S.profile.theme = t; saveCache(); } catch { }
  };
  const mt = $('#menu-theme'); if (mt) mt.onclick = toggleTheme;
  const mi = $('#menu-theme-ico');
  const syncMenuTheme = () => { if (mi) mi.textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾'; };
  if (mt) mt.addEventListener('click', () => setTimeout(syncMenuTheme, 30));
  syncMenuTheme();
  const mc = $('#menu-close'); if (mc) mc.onclick = () => show('home');
  const mtitle = $('#menu-title'); if (mtitle) mtitle.onclick = () => show('aboutme');
  const mePhone = $('#me-phone'); if (mePhone) mePhone.onclick = () => { try { location.href = 'tel:+966535264774'; } catch (e) { } };
  /* تنقّل موحّد: زر رجوع في رأس كل شاشة فرعية، والضغط على العنوان يرجع للرئيسية */
  /* صفحة القسم بلا عنوان ولا سهم رجوع: الرجوع بزر الجوال نفسه */
  const NAV_TITLES = { library: 'المكتبة', favorites: 'المفضلة', trash: 'سلة المحذوفات', clean: 'تنظيف المساحة', backup: 'النسخ الاحتياطي', settings: 'الإعدادات', about: 'حول التطبيق', aboutme: 'من أنا' };
  Object.keys(NAV_TITLES).forEach(nm => {
    const sec = document.getElementById('screen-' + nm);
    if (!sec) return;
    if (sec.querySelector('.stx-head')) return;   /* الإعدادات عندها رأسها الخاص */
    if (sec.querySelector('.mnx-head')) return;
    if (nm === 'aboutme') return;   /* «من أنا» عندها زر رجوعها الذهبي داخل البطاقة (تصميم العميل) */
    let head = sec.querySelector('.section-head');
    if (!head) { head = el('div', 'section-head', '<h4>' + NAV_TITLES[nm] + '</h4>'); sec.prepend(head); }
    if (!head.querySelector('.nav-back')) {
      const b = el('button', 'nav-back', '›');
      b.setAttribute('aria-label', 'رجوع');
      b.onclick = () => goBack();
      head.prepend(b);
    }
  });
  /* المربع التعريفي: يظهر أول مرة بعد الدخول، ويُفتح من «حول التطبيق» */
  const abx = $('#sheet-aboutbox');
  const abxOk = $('#abx-ok');
  if (abxOk) abxOk.onclick = () => { try { LS.set('aboutbox_seen', '1'); } catch (e) { } closeSheets(); };
  const abxBtn = $('#btn-aboutbox');
  if (abxBtn) abxBtn.onclick = () => openSheet('sheet-aboutbox');
  window.__mmMaybeAboutbox = function () {
    try {
      if (!abx || LS.get('aboutbox_seen')) return;
      if (!S.user || S.user.guest) return;
      if (S._abxShown) return;
      S._abxShown = true;
      setTimeout(() => { if (!document.querySelector('.sheet:not([hidden])')) openSheet('sheet-aboutbox'); }, 700);
    } catch (e) { }
  };

  const homeTap = document.querySelectorAll('.app-top .emblem-ring, .app-top .head-center');
  homeTap.forEach(n => { n.style.cursor = 'pointer'; n.onclick = () => show('home'); });

  renderChangelog();
  renderAutoBackup();
  const wcCreate = $('#wc-create'), wcHave = $('#wc-have'), wcSkip = $('#wc-skip');
  if (wcCreate) wcCreate.onclick = () => {
    $('#wc-first').value = ''; $('#wc-last').value = ''; $('#wc-email').value = '';
    openSheet('sheet-wc-create');
  };
  if (wcHave) wcHave.onclick = () => { $('#wc-si-email').value = ''; openSheet('sheet-wc-signin'); };
  const wcClose = $('#wc-close'); if (wcClose) wcClose.onclick = closeAccountScreen;
  const accChip = $('#btn-account');
  if (accChip) accChip.onclick = () => {
    const cur = currentAccount();
    const full = cur ? [cur.first, cur.last].filter(Boolean).join(' ').trim() : '';
    const nm = full || (S.profile && S.profile.name) || 'بدون حساب';
    const em = (cur && cur.email) || 'بياناتك محفوظة على هذا الجهاز';
    const an = $('#ac-name'), ae = $('#ac-email'), aa = $('#ac-avatar');
    if (an) an.textContent = nm;
    if (ae) ae.textContent = em;
    if (aa) aa.textContent = nm.trim().charAt(0);
    openSheet('sheet-account');
  };
  const acClose = $('#ac-close'); if (acClose) acClose.onclick = closeSheets;
  const acOut = $('#ac-signout');
  if (acOut) acOut.onclick = () => {
    closeSheets();
    try { LS.set(ACCCUR, 'null'); } catch (e) { }
    try { DB.reset(); IDB.reset(); } catch (e) { }
    accountFromApp = true;
    const x = document.querySelector('#wc-close'); if (x) x.hidden = false;
    show('welcome');
    toast('خرجت من الحساب — بياناتك باقية', 3000);
  };
  const lockOut = $('#btn-lock-out');
  if (lockOut) lockOut.onclick = () => {
    /* خروج من الحساب فقط: البيانات والقفل يبقون زي ما هم */
    try { LS.set(ACCCUR, 'null'); } catch (e) { }
    try { DB.reset(); IDB.reset(); } catch (e) { }
    accountFromApp = true;
    const x = document.querySelector('#wc-close'); if (x) x.hidden = false;
    show('welcome');
    toast('خرجت من الحساب — بياناتك باقية', 3000);
  };
  const wcc = $('#wc-create-cancel'); if (wcc) wcc.onclick = closeSheets;
  const wsc = $('#wc-si-cancel'); if (wsc) wsc.onclick = closeSheets;
  const wcgo = $('#wc-create-go');
  if (wcgo) wcgo.onclick = () => {
    const f = $('#wc-first').value.trim(), l = $('#wc-last').value.trim(), e = $('#wc-email').value.trim();
    if (!f) return toast('اكتب اسمك الأول');
    if (!e || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return toast('اكتب بريد صحيح');
    createLocalAccount(f, l, e);
    loadAll();                       /* نحمّل بيانات هذا الحساب تحديدًا (الحساب الجديد يبدأ فاضي) */
    accountFromApp = false; const wcx = document.querySelector('#wc-close'); if (wcx) wcx.hidden = true;
    closeSheets(); show('home'); renderHome();
    toast('أهلاً ' + f + ' 👋', 3000);
  };
  const wcsi = $('#wc-si-go');
  if (wcsi) wcsi.onclick = () => {
    const e = $('#wc-si-email').value.trim();
    if (!e) return toast('اكتب بريدك');
    const acc = signInLocal(e);
    loadAll();                       /* بيانات الحساب اللي دخل عليه فقط */
    accountFromApp = false; const wcx2 = document.querySelector('#wc-close'); if (wcx2) wcx2.hidden = true;
    closeSheets(); show('home'); renderHome();
    toast(acc.first ? ('أهلاً ' + acc.first) : 'دخلت', 2500);
  };
  const abk = $('#btn-auto-bk'); if (abk) abk.onclick = () => {
    try {
      const on = !window.MMNative.autoBackupEnabled();
      window.MMNative.setAutoBackup(on);
      if (on) {
        let r = ''; try { r = window.MMNative.runAutoBackupNow() || ''; } catch (e) { r = ''; }
        toast(r.indexOf('نسخة') >= 0 ? 'شغالة، وسوّيت لك نسخة الحين' : 'النسخة التلقائية شغالة', 3000);
      } else { toast('وقفت النسخة التلقائية'); }
      renderAutoBackup();
    } catch (e) { toast('ما تغيّر'); }
  };
  const abkNow = $('#btn-auto-bk-now'); if (abkNow) abkNow.onclick = () => {
    let r = ''; try { r = window.MMNative.runAutoBackupNow() || ''; } catch (e) { r = ''; }
    toast(r && r.indexOf('نسخة') >= 0 ? 'انحفظت نسخة جديدة' : 'ما قدرت أسوي نسخة', 3000);
    renderAutoBackup();
  };
  document.querySelectorAll('#bk-roots input[data-root]').forEach(i => {
    const set = () => i.parentElement.classList.toggle('on', i.checked);
    i.addEventListener('change', set); set();
  });
  $('#sel-lock').onchange = async (e) => {
    const v = Number(e.target.value);
    try { await rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { auto_lock_min: v } }); S.profile.auto_lock_min = v; saveCache(); toast('انحفظ'); }
    catch { toast('ما انحفظ'); }
  };
  $('#btn-pin').onclick = () => { $('#pin-new').value = ''; openSheet('sheet-pin'); };
  $('#btn-pin-save').onclick = async () => {
    const p = $('#pin-new').value.trim();
    if (!/^\d{4}$/.test(p)) return toast('٤ أرقام بالضبط');
    await setPin(p); closeSheets(); renderSettings();
  };
  $('#btn-pin-remove').onclick = async () => {
    await rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { pin_hash: null } });
    S.profile.pin_hash = null; saveCache(); closeSheets(); renderSettings(); toast('انحذف PIN');
  };
  $('#btn-bio').onclick = () => {
    if (!NATIVE) { enrollBiometric(); return; }
    let state = 'no';
    try { state = window.MMNative.biometricState(); } catch (e) { }
    if (state === 'none') {
      try { window.MMNative.openFingerprintSettings(); } catch (e) { }
      toast('سجّل بصمتك من إعدادات الجوال، وارجع للتطبيق', 5000);
      return;
    }
    if (state === 'no') { toast('جهازك ما يدعم البصمة', 4000); return; }
    let on = false;
    try { on = window.MMNative.biometricEnabled(); } catch (e) { }
    const ok = window.MMNative.setBiometric(!on);
    toast(ok ? (on ? 'انقفلت البصمة' : 'فعّلنا البصمة — تفتح التطبيق ببصمتك') : 'ما قدرنا نفعّل البصمة', 4000);
    renderSettings();
  };
  $('#btn-biometric').onclick = biometricUnlock;

  $('#btn-vault-key').onclick = () => { $('#vk-pass').value = ''; openSheet('sheet-vaultkey'); $('#btn-vk-save').onclick = () => { S.vaultKey = $('#vk-pass').value; closeSheets(); toast('مفتاح الخزنة جاهز لهذه الجلسة'); }; $('#btn-vk-cancel').onclick = closeSheets; };
  const openBackup = () => { $('#bk-pass').value = ''; $('#bk-q').value = ''; $('#bk-a').value = ''; openSheet('sheet-backup'); };
  $('#btn-backup-main').onclick = openBackup;
  $('#btn-reminder-backup').onclick = openBackup;
  $('#btn-clean').onclick = () => show('clean');
  $('#btn-clean-b').onclick = () => show('clean');
  $('#btn-clean-scan').onclick = () => renderClean();
  $('#btn-restore-main').onclick = () => startRestoreFlow();
  const bvf = $('#btn-vault-folder'); if (bvf) bvf.onclick = () => { S.kindFilter = 'secret'; show('recent'); };
  const btg = $('#btn-tags'); if (btg) btg.onclick = () => { show('library'); };
  const bfil = $('#btn-filter'); if (bfil) bfil.onclick = () => {
    const body = $('#list-body'); body.innerHTML = '';
    $('#list-title').textContent = 'تصفية حسب النوع';
    const all = el('div', 'item', '<div class="meta"><b>الكل</b></div>');
    all.onclick = () => { closeSheets(); S.kindFilter = null; show('recent'); };
    body.appendChild(all);
    CATS.concat([{ kind: 'secret', label: 'كلمة سر', ico: '🔐' }]).forEach(c => {
      const b = el('div', 'item', `<div class="ico">${c.ico}</div><div class="meta"><b>${c.label}</b></div>`);
      b.onclick = () => { closeSheets(); S.kindFilter = c.kind; show('recent'); };
      body.appendChild(b);
    });
    openSheet('sheet-list');
  };
  $('#btn-bk-go').onclick = async () => {
    const p = $('#bk-pass').value.trim(), q = $('#bk-q').value.trim(), a = $('#bk-a').value.trim();
    if (p && !q) { toast('اكتب سؤال الأمان عشان تقدر ترجع كلمة السر'); return; }
    if (p && q && !a) { toast('اكتب جواب السؤال'); return; }
    closeSheets();
    await startBackup(p, q, a);
  };
  /* ---- نسخة مشفّرة: كلمة السر مرتين عند الإنشاء، والبريد+كلمة السر عند الاسترجاع ---- */
  let encMode = 'backup';
  const encOpen = (mode) => {
    encMode = mode;
    const acct = currentAccount() || {};
    const em = $('#enc-email');
    if (!em) return;
    em.value = acct.email || '';
    em.readOnly = (mode === 'backup');
    $('#enc-title').textContent = mode === 'backup' ? 'نسخة مشفّرة' : 'استرجاع من نسخة مشفّرة';
    $('#enc-sub').textContent = mode === 'backup'
      ? 'كل ملف ينشفّر بكلمة سرك. بدونها ما ينفتح ولا باسمه.'
      : 'اكتب البريد المسجّل وكلمة السر اللي سوّيت بها النسخة.';
    $('#enc-pass2-wrap').hidden = (mode !== 'backup');
    $('#enc-policy-wrap').hidden = (mode === 'backup');
    $('#enc-warn').hidden = false;
    $('#enc-pass').value = ''; $('#enc-pass2').value = '';
    openSheet('sheet-enc');
  };
  // في المتصفح ما فيه تشفير على الجهاز — نخفي البطاقة بدل زر ما يسوي شي
  if (!NATIVE && $('#bk-enc-card')) $('#bk-enc-card').hidden = true;
  if ($('#btn-enc-backup')) $('#btn-enc-backup').onclick = () => encOpen('backup');
  if ($('#btn-enc-restore')) $('#btn-enc-restore').onclick = () => encOpen('restore');
  if ($('#btn-enc-cancel')) $('#btn-enc-cancel').onclick = closeSheets;
  if ($('#btn-enc-go')) $('#btn-enc-go').onclick = () => {
    const email = ($('#enc-email').value || '').trim();
    const pass = $('#enc-pass').value || '';
    if (!email || email.indexOf('@') < 0) { toast('اكتب البريد المسجّل في ذاكرتي'); return; }
    if (pass.length < 6) { toast('كلمة السر ٦ حروف على الأقل'); return; }
    if (encMode === 'backup') {
      if (($('#enc-pass2').value || '') !== pass) { toast('كلمتا السر ما تتطابقان'); return; }
      closeSheets();
      progress(1, 'نجهز النسخة المشفّرة…');
      try { window.MMNative.encBackup(email, pass); }
      catch (e) { progress(null); toast('ما بدت النسخة: ' + e.message, 6000); }
      return;
    }
    const policy = $('#enc-policy').value || 'skip';
    closeSheets();
    progress(5, 'نفتح النسخة…');
    let list = null;
    try { list = JSON.parse(window.MMNative.encList(email, pass) || 'null'); }
    catch (e) { progress(null); toast('تعذّر فتح النسخة — تأكد من البريد وكلمة السر', 8000); return; }
    if (!Array.isArray(list)) { progress(null); toast((list && list.error) || 'تعذّر فتح النسخة — تأكد من البريد وكلمة السر', 8000); return; }
    const names = list.map(o => o.stored).filter(Boolean);
    if (!names.length) { progress(null); toast('ما فيه عناصر في هذي النسخة'); return; }
    progress(10, 'نرجّع ' + names.length + ' ملف…');
    try { window.MMNative.encRestore(email, pass, JSON.stringify(names), policy); }
    catch (e) { progress(null); toast('ما بدت الاستعادة: ' + e.message, 6000); }
  };
  $('#btn-rs-cancel').onclick = closeSheets;
  $('#btn-rs-go').onclick = () => {
    const pass = $('#rs-pass').value, ans = $('#rs-answer').value;
    const policy = $('#rs-policy').value;
    closeSheets();
    progress(3, 'نستعيد…');
    try { window.MMNative.startRestore(JSON.stringify({ password: pass || '', answer: ans || '', policy, account_email: ((currentAccount() || {}).email || '') }), pendingRestoreUri); }
    catch (e) { progress(null); toast('ما بدت الاستعادة: ' + e.message); }
  };
  $('#btn-export').onclick = openBackup;
  if ($('#btn-backup-quick')) $('#btn-backup-quick').onclick = openBackup;
  $('#btn-backup-cancel').onclick = closeSheets;
  $('#btn-ci-cancel').onclick = closeSheets;

  $('#btn-cloud-import').onclick = () => { $('#ci-email').value = ''; $('#ci-pass').value = ''; openSheet('sheet-cloud'); };
  $('#btn-ci-go').onclick = async () => { const e = $('#ci-email').value.trim(), p = $('#ci-pass').value; if (!e || !p) { toast('اكتب البريد وكلمة المرور'); return; } closeSheets(); await cloudImport(e, p); };
  $('#btn-import').onclick = () => startRestoreFlow();

  $('#btn-activity').onclick = showActivity;

  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, touchActivity, { passive: true }));
  window.addEventListener('online', () => { S.online = true; toast('رجع الاتصال'); loadAll().catch(() => { }); });
  window.addEventListener('offline', () => { S.online = false; setSync('off', 'بدون اتصال'); });
}

/* ---------------- boot ---------------- */
async function boot() {
  /* هجرة لمرة واحدة: تحويل الوضع للداكن لكل من عنده اختيار قديم، وبعدها اختياره يثبت */
  try {
    if (!LS.get('mm_theme_migrated_v2', null)) {
      LS.set('mm_theme', 'dark');
      LS.set('mm_theme_migrated_v2', '1');
    }
  } catch (e) { }
  applyTheme(LS.get('mm_theme', 'dark'));
  try { initImageViewer(); } catch (e) { }
  S.lang = LS.get('mm_lang', 'ar');
  if (S.lang === 'en') setTimeout(() => applyLang('en'), 400);
  const av = $('#app-version'); if (av) av.textContent = VERSION;
  // inside the APK the system navigation bar sits over the bottom edge
  if (NATIVE) {
    let inset = 0;
    try { inset = Number(window.MMNative.bottomInsetDp ? window.MMNative.bottomInsetDp() : 0) || 0; } catch (e) { inset = 0; }
    document.documentElement.style.setProperty('--safe-b', inset + 'px');
    document.body.style.paddingBottom = (96 + inset) + 'px';
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  try { wire(); } catch (e) { try { window.__mmErr && window.__mmErr('WIRE: ' + (e && (e.stack || e.message))); } catch (x) { } }
  try { hydrateIcons(); } catch (e) { }
  requestAnimationFrame(() => requestAnimationFrame(() => {
    setTimeout(() => { const b = $('#boot'); if (b) b.classList.add('hide'); }, 1200);
  }));
  try { await loadAll(); } catch (e) { }
  setTimeout(() => { try { scheduleBackupNudge(); } catch (e) { } }, 2500);
  setTimeout(() => {
    try {
      const s = window.MMNative && window.MMNative.takePendingShare ? window.MMNative.takePendingShare() : '';
      if (s) MM.onShare(s);
    } catch (e) { }
  }, 600);
  const acc = currentAccount();
  if (hasLock()) lockApp();
  else if (!acc || acc.guest) show('welcome');   /* الحساب إلزامي: ما فيه دخول بدون حساب */
  else { applyAccountName(acc); show('home'); }
}
document.addEventListener('DOMContentLoaded', boot);
/* فحص التحديث تلقائيًا بعد الإقلاع، عشان تظهر بطاقة «فيه تحديث» في الرئيسية */
setTimeout(function () { try { checkUpdate(false); } catch (e) { } }, 2500);


/* ---------------- native bridge (Android APK) ---------------- */
const NATIVE = !!window.MMNative;
let pendingRestoreUri = null;
let lastBackupEncrypted = false;
const flatName = (p) => String(p).replace(/\//g, '_');

function b64ToBlob(b64, mime) {
  const bin = atob(b64), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: mime || 'application/octet-stream' });
}
function blobToB64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = rej; r.readAsDataURL(blob);
  });
}

function chosenRoots() {
  const box = $('#bk-roots');
  if (!box) return '';
  return Array.from(box.querySelectorAll('input[type=checkbox]')).filter(c => c.checked).map(c => c.dataset.root).join(',');
}

async function startBackup(password, question, answer) {
  if (!NATIVE) return exportBackup(password);
  try {
    const d = DB.load();
    const appData = JSON.stringify({ profile: d.profile, folders: d.folders, items: d.items, item_versions: d.item_versions || [] });
    lastBackupEncrypted = !!password;
    progress(2, 'نجهز النسخة…');
    window.MMNative.startBackup(JSON.stringify({
      password: password || '', question: question || '', answer: answer || '', app_data: appData,
      account_email: ((currentAccount() || {}).email || ''),
      roots: chosenRoots()
    }));
  } catch (e) { progress(null); toast('ما بدت النسخة: ' + e.message, 6000); }
}

window.MM = Object.assign({
  onProgress(done, total, path) {
    const pct = total ? Math.min(99, (done / total) * 100) : 50;
    const name = String(path || '').split('/').pop();
    progress(pct, 'نجهز النسخة… ' + Math.round(pct) + '%' + (name ? ' · ' + name : ''));
  },
  onCancel() { progress(null); },
  onUpdate(state) {
    const hint = $('#update-hint');
    if (state === 'downloading') {
      if (hint) hint.textContent = 'التنزيل شغّال في الخلفية — تقدر تطلع من التطبيق ويرجع يكمل.';
      toast('ننزّل التحديث في الخلفية', 4000);
      return;
    }
    if (state === 'installer') { if (hint) hint.textContent = 'نزّلنا النسخة الجديدة. أكمل التثبيت من النافذة اللي ظهرت.'; return; }
    if (state === 'needperm') { if (hint) hint.textContent = 'فعّل «السماح بتثبيت التطبيقات» لذاكرتي من الصفحة اللي فتحت، وارجع واضغط «تحقق من التحديث» مرة ثانية.'; toast('فعّل إذن التثبيت لذاكرتي ثم ارجع واضغط تحديث', 6000); return; }
    if (state === 'bad') { if (hint) hint.textContent = 'ملف التحديث ما نزل صح. جرّب مرة ثانية.'; return; }
    if (hint) hint.textContent = 'ما قدرنا ننزّل التحديث. تأكد من الاتصال وجرّب مرة ثانية.';
  },
  onError(msg) { progress(null); try { window.MMNative.recordError(msg); } catch (e) { } toast('ما تم: ' + msg, 8000); },
  onBackupDone(n) {
    progress(null);
    const d = DB.load();
    (d.backups = d.backups || []).push({ id: uuid(), created_at: nowISO(), items_count: (d.items || []).length, files_count: n, bytes: 0, encrypted: lastBackupEncrypted });
    if (d.backups.length > 20) d.backups = d.backups.slice(-20);
    const sb = $('#btn-share-backup'); if (sb) sb.hidden = false;
    scheduleBackupNudge();
    DB.flush();
    renderBackupCard();
    toast('خلصت النسخة — ' + n + ' ملف و' + (d.items || []).length + ' عنصر', 8000);
  },
  onEncBackupDone(json) {
    progress(null);
    let r = {}; try { r = JSON.parse(json); } catch (e) { }
    const line = $('#enc-last');
    if (line) line.textContent = 'آخر نسخة مشفّرة: ' + (r.count || 0) + ' ملف · ' + bytes(r.bytes || 0) + (r.folder ? ' · ' + r.folder : '');
    const bad = (r.errors || []).length;
    if (r.ok === false || bad) toast('خلصت النسخة المشفّرة مع ' + bad + ' ملف ما انسخ', 9000);
    else toast('خلصت النسخة المشفّرة — ' + (r.count || 0) + ' ملف', 9000);
  },
  onFileInfo(infoJson, uri) {
    progress(null);
    let info = {}; try { info = JSON.parse(infoJson); } catch (e) { }
    pendingRestoreUri = uri;
    $('#rs-summary').textContent = (info.files || 0) + ' ملف · ' + bytes(info.bytes || 0);
    $('#rs-pass-wrap').hidden = !info.has_password;
    $('#rs-q-wrap').hidden = !info.question;
    $('#rs-question').textContent = info.question || '';
    $('#rs-pass').value = ''; $('#rs-answer').value = '';
    openSheet('sheet-restore');
  },
  onRestoreDone(json) {
    progress(null);
    let r = {}; try { r = JSON.parse(json); } catch (e) { }
    if (r.account_mismatch) {
      const masked = r.backup_email_masked || '***';
      toast('هذي النسخة لحساب ثاني (' + masked + '). سجّل الدخول بنفس الحساب ثم أعد الاستعادة — ما تغيّر شي عندك.', 8000);
      return;
    }
    const data = r.app_data || {};
    if (data.items || data.folders) {
      const d = DB.load();
      if (Array.isArray(data.folders)) d.folders = data.folders;
      if (Array.isArray(data.items)) d.items = data.items;
      if (Array.isArray(data.item_versions)) d.item_versions = data.item_versions;
      if (data.profile && data.profile.name) d.profile = Object.assign({}, d.profile, data.profile, { id: UID });
      d.saved_at = nowISO();
      DB.flush();
      loadAll().then(() => { refreshLists(); renderSettings(); });
    }
    toast('رجعت النسخة: ' + (r.written || 0) + ' ملف · تخطّينا ' + (r.skipped || 0) + ' · فشل ' + (r.failed || 0), 9000);
  }
}, MM_EXTRA);

/* ---------------- English toggle ----------------
   Lightweight: exact-string dictionary applied to text nodes, so nothing in the
   markup has to be tagged. Switching back restores the original Arabic nodes. */
const EN = {
  'الرئيسية': 'Home', 'المكتبة': 'Library', 'المفضلة': 'Favorites', 'الإعدادات': 'Settings',
  'أهلاً': 'Welcome', 'عنصر محفوظ': 'items saved', 'ملف': 'files', 'نسخة احتياطية': 'Backup',
  'المساحة المستخدمة': 'Storage used', 'الحد المجاني 1 GB': 'Free plan 1 GB',
  'آخر الإضافات': 'Recently added', 'الكل': 'All', 'سلة المحذوفات': 'Trash', 'فتح': 'Open',
  'ما فيه شيء محفوظ بعد.': 'Nothing saved yet.', 'اضغط + وأضف أول شيء.': 'Tap + to add your first item.',
  'ابحث في كل شيء…': 'Search everything…', 'متزامن': 'Synced', 'بدون اتصال': 'Offline', 'جارٍ التحميل': 'Loading',
  'إضافة جديدة': 'Add new', 'ملاحظة': 'Note', 'صورة': 'Photo', 'فيديو': 'Video', 'صوت': 'Audio',
  'رابط': 'Link', 'كود': 'Code', 'كلمة سر': 'Password', 'مجلد +': 'Folder +',
  'الأحدث': 'Newest', 'الأقدم': 'Oldest', 'الاسم': 'Name', 'النوع': 'Type',
  'العنوان': 'Title', 'المحتوى': 'Content', 'الوسوم (بفاصلة)': 'Tags (comma separated)',
  'حفظ': 'Save', 'إلغاء': 'Cancel', 'تعديل': 'Edit', 'تنزيل': 'Download', 'مشاركة': 'Share',
  'حذف': 'Delete', 'النسخ السابقة': 'Previous versions', 'نقل إلى مجلد…': 'Move to folder…',
  'إضافة للمفضلة': 'Add to favorites', 'إزالة من المفضلة': 'Remove from favorites',
  'اختيار ملف': 'Choose file', 'ما فيه ملف': 'No file', 'تلميح (اختياري)': 'Hint (optional)',
  'المظهر': 'Theme', 'داكن': 'Dark', 'فاتح': 'Light', 'القفل التلقائي': 'Auto-lock',
  'رمز PIN': 'PIN code', 'فتح بالبصمة': 'Biometric unlock', 'كلمة مرور الخزنة السرية': 'Vault passphrase',
  'نسخة احتياطية كاملة': 'Full backup', 'استعادة من نسخة': 'Restore from backup',
  'آخر نسخة سحابية': 'Last cloud backup', 'الأجهزة والدخول': 'Devices & sign-ins',
  'سجل النشاط': 'Activity log', 'النسخة': 'Version', 'تسجيل الخروج': 'Sign out',
  'إعداد': 'Set up', 'تغيير': 'Change', 'مسجلة': 'Enabled', 'عرض': 'View', 'معطّل': 'Off',
  'ما فيه': 'None', 'كل ما يهمك... محفوظ دائماً': 'Everything that matters, always kept',
  'إنشاء حساب': 'Create account', 'عندي حساب — دخول': 'I have an account', 'دخول': 'Sign in',
  'البريد الإلكتروني': 'Email', 'كلمة المرور': 'Password', 'تأكيد كلمة المرور': 'Confirm password',
  'الاسم': 'Name', 'نسيت كلمة المرور': 'Forgot password', 'إنشاء حساب جديد': 'Create a new account',
  'التطبيق مقفل': 'App locked', 'اكتب رمز PIN للمتابعة': 'Enter your PIN to continue',
  'استخدم البصمة': 'Use fingerprint', 'رمز غلط': 'Wrong code', 'أهلاً ': 'Welcome ',
  'بياناتك محفوظة في السحابة، ترجع لك حتى بعد حذف التطبيق.': 'Your data lives in the cloud and comes back even after you delete the app.',
  '٨ أحرف على الأقل. مافيه تأكيد بريد — الحساب يشتغل فوراً.': 'At least 8 characters. No email confirmation — the account works right away.',
  'إنشاء الحساب': 'Create account', 'إنشاء حساب': 'Create account', 'عندي حساب — دخول': 'I have an account',
  'نسيت كلمة المرور': 'Forgot password', 'تأكيد كلمة المرور': 'Confirm password', 'الاسم': 'Name',
  'البريد الإلكتروني': 'Email', 'كلمة المرور': 'Password', 'دخول': 'Sign in', 'رجوع': 'Back',
  'مفضلة': 'favorites', 'آخر مزامنة: ': 'Last sync: ', 'المكتبة': 'Library',
  'ما فيه مفضلة بعد.': 'No favorites yet.', 'ما فيه مفضلة بعد. اضغط ☆ على أي عنصر.': 'No favorites yet. Tap ☆ on any item.',
  'هذا المجلد فاضي.': 'This folder is empty.', 'السلة فاضية.': 'Trash is empty.',
  'تفريغ السلة': 'Empty trash', 'العناصر هنا تبقى ٣٠ يوماً ثم تُحذف نهائياً.': 'Items stay here for 30 days, then are deleted for good.',
  'ذاكرتي — كل ما يهمك... محفوظ دائماً': 'My Memory — everything that matters, always kept',
  'نسخة احتياطية كاملة': 'Full backup', 'آخر نسخة سحابية': 'Last cloud backup', 'آخر نسخة نزّلتها': 'Last export you downloaded',
  'اسم المجلد؟': 'Folder name?', 'الاسم الجديد؟': 'New name?', 'حذف نهائي؟ ما يرجع أبداً.': 'Delete permanently? This cannot be undone.',
  'ما فيه شيء محفوظ بعد.\n': 'Nothing saved yet.', 'معطّل': 'Off', 'دقيقة': '1 minute', '٥ دقائق': '5 minutes', '١٥ دقيقة': '15 minutes', 'ساعة': '1 hour',
  'نقل إلى': 'Move to', 'بدون مجلد': 'No folder', 'إضافة': 'Add', 'نسخة احتياطية': 'Backup',
  'تجهيز النسخة…': 'Preparing backup…', 'تنزيل الملفات… ': 'Downloading files… ', 'تجميع الملف…': 'Packing…',
  'قراءة الملف…': 'Reading file…', 'المجلدات…': 'Folders…', 'العناصر… ': 'Items… ',
  'الأجهزة والدخول': 'Devices & sign-ins', 'سجل النشاط': 'Activity log', 'ما فيه أجهزة مسجلة.': 'No devices recorded.',
  'ما فيه نشاط بعد.': 'No activity yet.', 'النسخ السابقة': 'Previous versions', 'ما فيه نسخ سابقة. أول نسخة تنحفظ لما تستبدل الملف.': 'No earlier versions yet. One is kept each time you replace the file.',
  'إظهار': 'Show', 'نسخ': 'Copy', 'انكوبت': 'Copied', 'تم': 'Done', 'انحفظ': 'Saved', 'انحفظ في السحابة': 'Saved to the cloud'
};
const _orig = new WeakMap();
const normKey = (t) => t.replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
const EN_NORM = {};
Object.keys(EN).forEach(k => { EN_NORM[normKey(k)] = EN[k]; });
function translateNode(node, on) {
  if (node.nodeType === 3) {
    const raw = node.nodeValue, key = normKey(raw);
    if (!key) return;
    if (on) {
      const val = EN_NORM[key] || EN[key];
      if (val) { if (!_orig.has(node)) _orig.set(node, raw); node.nodeValue = val; }
    } else if (_orig.has(node)) { node.nodeValue = _orig.get(node); }
    return;
  }
  if (node.nodeType !== 1) return;
  if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE') return;
  const ph = node.getAttribute && node.getAttribute('placeholder');
  if (ph) {
    if (on && EN[ph]) { if (!node._phOrig) node._phOrig = ph; node.setAttribute('placeholder', EN[ph]); }
    else if (!on && node._phOrig) node.setAttribute('placeholder', node._phOrig);
  }
  node.childNodes.forEach(c => translateNode(c, on));
}
function applyLang(lang, root) {
  const on = lang === 'en';
  if (on) watchLang(); else if (_observer) { _observer.disconnect(); _observer = null; }
  document.documentElement.dir = on ? 'ltr' : 'rtl';
  document.documentElement.lang = on ? 'en' : 'ar';
  translateNode(root || document.body, on);
  LS.set('mm_lang', lang);
  S.lang = lang;
  if (S.user) setTimeout(() => { try { refreshLists(); } catch (e) { } }, 40);
}
let _langTimer = null, _observer = null;
function watchLang() {
  if (_observer) _observer.disconnect();
  _observer = new MutationObserver(() => {
    if (S.lang !== 'en') return;
    clearTimeout(_langTimer);
    _langTimer = setTimeout(() => translateNode(document.body, true), 80);
  });
  _observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
function toggleLang() {
  const next = (S.lang === 'en') ? 'ar' : 'en';
  applyLang(next);
  rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { lang: next } }).catch(() => { });
  if (S.profile) { S.profile.lang = next; saveCache(); }
  renderSettings();
  toast(next === 'en' ? 'English enabled' : 'رجعت العربية');
  refreshLists();
}
