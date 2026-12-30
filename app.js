/* ذاكرتي | My Memory — client
   Supabase (auth + Postgres + Storage) with per-user RLS. No frameworks, no CDN. */
'use strict';

const CFG = window.MM_CONFIG || {};
const API = (CFG.url || '').replace(/\/$/, '');
const KEY = CFG.key || '';
const VERSION = (window.MM_VERSION || '1.0.0');
const MAX_FILE = 50 * 1024 * 1024;   // Supabase free plan hard limit per file

/* ---------------- tiny helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bytes = (n) => { n = Number(n || 0); if (n < 1024) return n + ' B'; if (n < 1048576) return (n / 1024).toFixed(0) + ' KB'; if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB'; return (n / 1073741824).toFixed(2) + ' GB'; };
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
const KIND_NAME = { note: 'ملاحظة', link: 'رابط', file: 'ملف', image: 'صورة', video: 'فيديو', audio: 'صوت', pdf: 'PDF', doc: 'مستند', code: 'كود', secret: 'كلمة سر' };

/* ---------------- session ---------------- */
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem(k); } catch { } }
};
const SESSION_KEY = 'mm_session';
const S = {
  session: LS.get(SESSION_KEY, null),
  user: null, profile: null,
  folders: [], items: [],
  route: 'home', folderId: null, tag: null,
  sort: 'new', query: '',
  addKind: null, editKind: null, pendingFile: null, editId: null,
  vaultKey: null, locked: false, lastActive: Date.now(),
  syncedAt: null, online: navigator.onLine
};
const cacheKey = (uid, what) => 'mm_' + what + '_' + uid;

function setSession(sess) { S.session = sess; if (sess) LS.set(SESSION_KEY, sess); else LS.del(SESSION_KEY); }
function tokenValid() { return S.session && S.session.access_token && S.session.expires_at > Date.now() + 30000; }

/* ---------------- API client ---------------- */
async function api(path, opts = {}) {
  const url = API + path;
  const headers = Object.assign({ apikey: KEY, 'Content-Type': 'application/json' }, opts.headers || {});
  if (opts.auth !== false && S.session) headers.Authorization = 'Bearer ' + S.session.access_token;
  const res = await fetch(url, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (res.status === 401 && S.session && !String(path).startsWith('/auth/v1')) {
    // the account behind this session is gone or the token was revoked
    signOut(true); show('welcome'); toast('انتهت الجلسة — سجّل الدخول من جديد', 4000);
    throw new Error('session ended');
  }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error)) || ('HTTP ' + res.status);
    const err = new Error(msg); err.status = res.status; err.data = data; throw err;
  }
  return data;
}

async function signIn(email, password) {
  const d = await api('/auth/v1/token?grant_type=password', { method: 'POST', auth: false, body: { email, password } });
  await acceptAuth(d);
}
async function signUp(email, password, name) {
  const d = await api('/auth/v1/signup', { method: 'POST', auth: false, body: { email, password, data: { name } } });
  if (!d.access_token) throw new Error('تم إنشاء الحساب، لكن يحتاج تأكيد البريد. فعّل «تأكيد البريد» أو جرّب الدخول.');
  await acceptAuth(d);
}
async function acceptAuth(d) {
  const sess = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: { id: d.user.id, email: d.user.email } };
  setSession(sess); S.user = sess.user;
  await loadAll();
}
async function refreshSession() {
  if (!S.session || !S.session.refresh_token) return false;
  try {
    const d = await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', auth: false, body: { refresh_token: S.session.refresh_token } });
    const sess = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: Date.now() + (d.expires_in || 3600) * 1000, user: { id: d.user.id, email: d.user.email } };
    setSession(sess); S.user = sess.user; return true;
  } catch (e) { return false; }
}
async function ensureToken() {
  if (tokenValid()) return true;
  const ok = await refreshSession();
  return ok;
}
async function signOut(keepCache) {
  try { await api('/auth/v1/logout', { method: 'POST' }); } catch { }
  if (S.user && !keepCache) { LS.del(cacheKey(S.user.id, 'data')); LS.del(cacheKey(S.user.id, 'pin')); }
  setSession(null); S.user = null; S.profile = null; S.items = []; S.folders = [];
  S.vaultKey = null; S.locked = false;
  show('welcome'); $('#app').hidden = true;
}

/* ---------------- data ---------------- */
async function rest(table, { select = '*', filters = '', method = 'GET', body, single = false } = {}) {
  await ensureToken();
  const q = select ? ('?select=' + encodeURIComponent(select) + (filters ? '&' + filters : '')) : (filters ? '?' + filters : '');
  const headers = { Prefer: method === 'POST' || method === 'PATCH' ? 'return=representation' : 'return=minimal' };
  if (single) headers.Accept = 'application/vnd.pgrst.object+json';
  return api('/rest/v1/' + table + q, { method, body, headers });
}

async function loadAll() {
  setSync('busy', 'جارٍ التحميل');
  try {
    const [prof, folders, items] = await Promise.all([
      rest('profiles', { filters: 'id=eq.' + S.user.id }),
      rest('folders', { filters: 'user_id=eq.' + S.user.id + '&deleted_at=is.null&order=name.asc' }),
      rest('items', { filters: 'user_id=eq.' + S.user.id + '&order=created_at.desc&limit=2000' })
    ]);
    S.profile = (prof && prof[0]) || null;
    S.folders = folders || [];
    S.items = items || [];
    S.syncedAt = nowISO();
    saveCache();
    setSync('ok', 'متزامن');
    registerDevice();
  } catch (e) {
    const cached = LS.get(cacheKey(S.user.id, 'data'), null);
    if (cached) {
      S.profile = cached.profile; S.folders = cached.folders; S.items = cached.items; S.syncedAt = cached.at;
      setSync('off', 'بدون اتصال');
      toast('ما قدرنا نتصل — تعرض لك آخر نسخة محفوظة');
    } else {
      setSync('off', 'خطأ');
      throw e;
    }
  }
}
function saveCache() {
  if (!S.user) return;
  LS.set(cacheKey(S.user.id, 'data'), { profile: S.profile, folders: S.folders, items: S.items, at: S.syncedAt });
}
function syncLabel() {
  const en = (S.lang === 'en');
  const stamp = S.syncedAt ? when(S.syncedAt) : '—';
  return (en ? 'Last sync: ' : 'آخر مزامنة: ') + stamp;
}
function setSync(state, text) {
  const d = $('#sync-dot'); if (!d) return;
  d.className = 'sync ' + (state === 'ok' ? '' : state);
  $('#sync-text').textContent = text;
  if (state === 'ok') { const st = $('#st-sync'); if (st) st.textContent = syncLabel(); }
}

async function registerDevice() {
  try {
    const name = (navigator.userAgent.match(/Android|iPhone|iPad|Windows|Mac|Linux/) || ['جهاز'])[0];
    const ua = navigator.userAgent.slice(0, 180);
    const existing = await rest('devices', { filters: 'user_id=eq.' + S.user.id + '&ua=eq.' + encodeURIComponent(ua) });
    if (existing && existing.length) {
      await rest('devices', { method: 'PATCH', filters: 'id=eq.' + existing[0].id, body: { last_seen: nowISO() } });
    } else {
      await rest('devices', { method: 'POST', body: { name, ua, platform: navigator.platform || '' } });
      await logActivity('دخول من جهاز جديد', name);
    }
  } catch { }
}
async function logActivity(action, detail) {
  try { await rest('activity', { method: 'POST', body: { action, detail: detail || null } }); } catch { }
}

/* ---------------- navigation ---------------- */
function show(name) {
  $$('section.screen').forEach(s => { s.hidden = s.dataset.screen !== name; });
  const app = $('#app');
  if (['home', 'library', 'favorites', 'trash', 'settings'].includes(name)) {
    app.hidden = false;
    $$('.tab').forEach(s => { s.hidden = s.dataset.screen !== name; });
    $$('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    S.route = name;
    if (name === 'home') renderHome();
    if (name === 'library') renderLibrary();
    if (name === 'favorites') renderFavorites();
    if (name === 'trash') renderTrash();
    if (name === 'settings') renderSettings();
  } else {
    app.hidden = true;
  }
  window.scrollTo(0, 0);
  if (S.lang === 'en') setTimeout(() => translateNode(document.body, true), 60);
}
function openSheet(id) { $('#sheet-backdrop').hidden = false; $('#' + id).hidden = false; }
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
        ? (it.file_name || '') + (it.file_size ? ' · ' + bytes(it.file_size) : '')
        : (it.body || '').slice(0, 70);
  row.innerHTML = `
    <div class="ico">${KIND_ICON[it.kind] || '📄'}</div>
    <div class="meta"><b>${esc(it.title || KIND_NAME[it.kind] || 'بدون عنوان')}</b><span>${esc(sub)} · ${when(it.created_at)}</span></div>
    <div class="act">${opts.trash
      ? `<button data-act="restore" title="استعادة">↺</button><button data-act="purge" title="حذف نهائي">🗑</button>`
      : `<button data-act="fav" title="مفضلة">${it.favorite ? '★' : '☆'}</button><button data-act="menu" title="خيارات">⋯</button>`}
    </div>`;
  row.addEventListener('click', (ev) => {
    const act = ev.target.closest('button')?.dataset.act;
    if (act === 'fav') { toggleFav(it); return; }
    if (act === 'menu') { openItemMenu(it); return; }
    if (act === 'restore') { restoreItem(it); return; }
    if (act === 'purge') { purgeItem(it); return; }
    openItem(it);
  });
  return row;
}

function renderHome() {
  const name = (S.profile && S.profile.name) || (S.user && S.user.email || '').split('@')[0] || 'صديقي';
  $('#greet-name').textContent = name;
  const live = activeItems();
  $('#st-items').textContent = live.length;
  $('#st-files').textContent = live.filter(i => i.file_path).length;
  $('#st-fav').textContent = live.filter(i => i.favorite).length;
  const used = live.reduce((a, i) => a + Number(i.file_size || 0), 0);
  $('#st-storage').textContent = bytes(used) + ' / 1 GB';
  $('#st-bar').style.width = Math.min(100, used / (1024 * 1024 * 1024) * 100) + '%';
  const st = $('#st-sync'); if (st) st.textContent = syncLabel();
  const recent = $('#home-recent'); recent.innerHTML = '';
  live.slice(0, 6).forEach(i => recent.appendChild(itemRow(i)));
  if (!live.length) recent.appendChild(el('div', 'empty', 'ما فيه شيء محفوظ بعد.<br>اضغط + وأضف أول شيء.'));
  const fav = $('#home-fav'); fav.innerHTML = '';
  live.filter(i => i.favorite).slice(0, 4).forEach(i => fav.appendChild(itemRow(i)));
  if (!live.some(i => i.favorite)) fav.appendChild(el('div', 'empty', 'ما فيه مفضلة بعد.'));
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

/* ---------------- storage ---------------- */
function safeName(name) { return (name || 'file').replace(/[^\w.\-]+/g, '_').slice(-80); }
function uploadFile(file, itemId, onProgress) {
  return new Promise(async (resolve, reject) => {
    if (file.size > MAX_FILE) return reject(new Error('الملف أكبر من 50 ميجا — الحد في الخطة المجانية.'));
    await ensureToken();
    const path = S.user.id + '/' + itemId + '/' + Date.now() + '_' + safeName(file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', API + '/storage/v1/object/vault/' + path);
    xhr.setRequestHeader('apikey', KEY);
    xhr.setRequestHeader('Authorization', 'Bearer ' + S.session.access_token);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'true');
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(path);
      else reject(new Error('فشل الرفع: ' + (xhr.responseText || xhr.status)));
    };
    xhr.onerror = () => reject(new Error('فشل الرفع — تحقق من الاتصال'));
    xhr.send(file);
  });
}
async function storageRemove(paths) {
  if (!paths.length) return;
  await ensureToken();
  await api('/storage/v1/object/vault', { method: 'DELETE', body: { prefixes: paths } });
}
async function signedUrl(path) {
  await ensureToken();
  const d = await api('/storage/v1/object/sign/vault/' + path, { method: 'POST', body: { expiresIn: 3600 } });
  return API + '/storage/v1' + d.signedURL;
}
async function downloadFile(path, name) {
  const url = await signedUrl(path);
  const a = document.createElement('a'); a.href = url; a.download = name || 'file'; a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}

/* ---------------- item view ---------------- */
async function openItem(it) {
  const box = $('#item-body');
  box.innerHTML = `<div class="iv-head"><h3>${esc(it.title || KIND_NAME[it.kind])}</h3>
    <div class="row gap"><button class="icon-btn" id="iv-close">×</button></div></div>
    <p class="small muted">${KIND_NAME[it.kind] || it.kind} · ${when(it.created_at)}${it.folder_id ? ' · ' + esc(folderName(it.folder_id)) : ''}</p>
    <div class="iv-media" id="iv-media"></div>
    <div id="iv-content"></div>
    <div class="iv-actions">
      ${it.kind !== 'secret' ? '<button class="chip" id="iv-edit">تعديل</button>' : ''}
      ${it.file_path ? '<button class="chip" id="iv-dl">تنزيل</button>' : ''}
      ${it.file_path ? '<button class="chip" id="iv-vers">النسخ السابقة</button>' : ''}
      ${it.kind === 'link' ? '<button class="chip" id="iv-open">فتح الرابط</button>' : ''}
      <button class="chip" id="iv-share">مشاركة</button>
      <button class="chip" id="iv-fav">${it.favorite ? '★ مفضلة' : '☆ مفضلة'}</button>
      <button class="chip danger" id="iv-del">حذف</button>
    </div>`;
  openSheet('sheet-item');
  $('#iv-close').onclick = closeSheets;
  $('#iv-edit') && ($('#iv-edit').onclick = () => { closeSheets(); openEdit(it); });
  $('#iv-fav').onclick = () => { toggleFav(it); closeSheets(); };
  $('#iv-del').onclick = () => softDelete(it);
  $('#iv-open') && ($('#iv-open').onclick = () => window.open(it.url, '_blank', 'noopener'));
  $('#iv-share').onclick = () => shareItem(it);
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

function openItemMenu(it) {
  const opts = [
    ['تعديل', () => { closeSheets(); openEdit(it); }],
    ['نقل إلى مجلد…', () => moveToFolder(it)],
    [it.favorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة', () => toggleFav(it)],
    ['حذف', () => softDelete(it)]
  ];
  $('#list-title').textContent = it.title || KIND_NAME[it.kind];
  const body = $('#list-body'); body.innerHTML = '';
  opts.forEach(([label, fn]) => {
    const b = el('div', 'item', `<div class="meta"><b>${esc(label)}</b></div>`);
    b.onclick = () => { closeSheets(); fn(); };
    body.appendChild(b);
  });
  openSheet('sheet-list');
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
function openAdd(kind) {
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
  $('#edit-hint').textContent = ['file', 'image', 'video', 'audio'].includes(kind) ? 'الحد الأقصى للملف 50 ميجا.' : '';
  openSheet('sheet-edit');
  setTimeout(() => $('#e-title').focus(), 250);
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
  const tags = $('#e-tags').value.split(',').map(s => s.trim()).filter(Boolean);
  const file = S.pendingFile;
  if (!title && !body && !url && !file) { toast('اكتب عنوان أو محتوى'); return; }
  const btn = $('#edit-form button[type=submit]'); btn.disabled = true;
  try {
    if (S.editId) {
      const it = S.items.find(x => x.id === S.editId);
      const patch = { title: title || (it.title || ''), body, url: url || null, tags, secret_hint: $('#e-hint').value.trim() || null };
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
      const id = crypto.randomUUID();
      let fileFields = {};
      if (file) {
        progress(3, 'جارٍ الرفع…');
        const path = await uploadFile(file, id, (p) => progress(3 + p * 92, 'جارٍ الرفع… ' + Math.round(p * 100) + '%'));
        fileFields = { file_path: path, file_name: file.name, file_mime: file.type, file_size: file.size };
      }
      const row = { id, kind, title: title || KIND_NAME[kind], body, url: url || null, tags, folder_id: S.folderId, ...fileFields };
      if (kind === 'secret') {
        if (!$('#e-secret').value) throw new Error('اكتب كلمة السر');
        const pass = await askVaultKey(); if (!pass) { progress(null); btn.disabled = false; return; }
        const enc = await encryptText($('#e-secret').value, pass);
        row.secret_cipher = enc.c; row.secret_iv = enc.iv; row.secret_hint = $('#e-hint').value.trim() || null;
      }
      const ins = await rest('items', { method: 'POST', body: row });
      S.items.unshift((ins && ins[0]) || row);
      progress(null); saveCache(); refreshLists(); closeSheets(); toast('انحفظ في السحابة');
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
async function tryUnlock() {
  if (await verifyPin(pinBuf)) { S.locked = false; pinBuf = ''; show('home'); touchActivity(); }
  else { pinBuf = ''; drawPinDots(); toast('رمز غلط'); }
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
    S.locked = false; show('home'); touchActivity();
  } catch (e) { toast('ما فتحت البصمة'); }
}

/* ---------------- settings ---------------- */
function renderSettings() {
  if (!S.user) { return; }
  $('#me-name').textContent = (S.profile && S.profile.name) || '—';
  $('#me-email').textContent = (S.user && S.user.email) || '—';
  $('#me-avatar').textContent = ((S.profile && S.profile.name) || 'ذ').trim().charAt(0);
  $('#btn-theme').textContent = (document.documentElement.dataset.theme === 'light') ? 'فاتح' : 'داكن';
  $('#sel-lock').value = String((S.profile && S.profile.auto_lock_min) || 0);
  $('#btn-lang').textContent = (S.lang === 'en') ? 'English' : 'العربية';
  $('#btn-pin').textContent = S.profile && S.profile.pin_hash ? 'تغيير' : 'إعداد';
  $('#btn-bio').textContent = LS.get(cacheKey(S.user.id, 'bio'), null) ? 'مسجلة' : 'إعداد';
  $('#app-version').textContent = VERSION;
  rest('backups', { filters: 'user_id=eq.' + S.user.id + '&order=created_at.desc&limit=1' })
    .then(r => { $('#last-backup').textContent = r && r[0] ? when(r[0].created_at) : 'ما فيه'; })
    .catch(() => { $('#last-backup').textContent = '—'; });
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

/* ---------------- backup: export / import ---------------- */
async function exportBackup() {
  if (!S.user) return;
  try {
    progress(1, 'تجهيز النسخة…');
    const items = S.items.slice();
    const folders = S.folders.slice();
    const files = [];
    const fileMap = {};
    let done = 0;
    for (const it of items) {
      if (!it.file_path) continue;
      try {
        const url = await signedUrl(it.file_path);
        const res = await fetch(url);
        const buf = new Uint8Array(await res.arrayBuffer());
        const entry = 'files/' + it.id + '__' + (it.file_name || 'file').replace(/[^\w.\-]+/g, '_');
        files.push({ name: entry, data: buf });
        fileMap[it.file_path] = entry;
      } catch (e) { }
      done++;
      progress(1 + (done / Math.max(1, items.filter(i => i.file_path).length)) * 90, 'تنزيل الملفات… ' + done);
    }
    const data = { app: 'mymemory', version: 1, exported_at: nowISO(), email: S.user.email, profile: S.profile, folders, items, fileMap };
    files.unshift({ name: 'data.json', data: TE.encode(JSON.stringify(data, null, 1)) });
    progress(95, 'تجميع الملف…');
    const blob = zipBuild(files);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'ذاكرتي-نسخة-' + new Date().toISOString().slice(0, 10) + '.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    await rest('backups', { method: 'POST', body: { kind: 'export', items_count: items.length, files_count: files.length - 1, bytes: blob.size, location: 'تنزيل' } }).catch(() => { });
    progress(null); toast('نزلت النسخة: ' + bytes(blob.size));
    logActivity('نسخة احتياطية', bytes(blob.size));
  } catch (e) { progress(null); toast('ما تمت النسخة: ' + e.message, 4200); }
}

async function importBackup(file) {
  if (!file) return;
  if (!confirm('استعادة من نسخة؟ العناصر الجديدة تنضاف لحسابك، والموجود ما ينحذف.')) return;
  try {
    progress(2, 'قراءة الملف…');
    const entries = await zipRead(await file.arrayBuffer());
    const dataEntry = entries.find(e => e.name === 'data.json');
    if (!dataEntry) throw new Error('ما فيه data.json داخل الملف');
    const data = JSON.parse(TD.decode(dataEntry.data));
    if (data.app !== 'mymemory') throw new Error('الملف مو نسخة ذاكرتي');
    const folderIdMap = {};
    let i = 0;
    for (const f of (data.folders || [])) {
      i++;
      progress(5 + (i / Math.max(1, data.folders.length)) * 20, 'المجلدات…');
      if (S.folders.some(x => x.id === f.id)) { folderIdMap[f.id] = f.id; continue; }
      try {
        await rest('folders', { method: 'POST', body: { id: f.id, name: f.name, parent_id: f.parent_id || null, color: f.color || null, icon: f.icon || null } });
        S.folders.push(f); folderIdMap[f.id] = f.id;
      } catch { }
    }
    const fileByPath = {};
    entries.filter(e => e.name.startsWith('files/')).forEach(e => fileByPath[e.name] = e.data);
    let n = 0, skipped = 0;
    for (const it of (data.items || [])) {
      n++;
      progress(25 + (n / Math.max(1, data.items.length)) * 70, 'العناصر… ' + n + '/' + data.items.length);
      if (S.items.some(x => x.id === it.id)) { skipped++; continue; }
      const row = { id: it.id, kind: it.kind, title: it.title, body: it.body, url: it.url, tags: it.tags || [], color: it.color || null, favorite: !!it.favorite, secret_cipher: it.secret_cipher || null, secret_iv: it.secret_iv || null, secret_hint: it.secret_hint || null, meta: it.meta || {}, created_at: it.created_at, folder_id: it.folder_id ? (folderIdMap[it.folder_id] || null) : null };
      const zipName = data.fileMap && it.file_path ? data.fileMap[it.file_path] : null;
      const bytesArr = zipName ? fileByPath[zipName] : null;
      if (bytesArr) {
        const f = new File([bytesArr], it.file_name || 'file', { type: it.file_mime || 'application/octet-stream' });
        try {
          const path = await uploadFile(f, it.id);
          row.file_path = path; row.file_name = it.file_name; row.file_mime = it.file_mime; row.file_size = bytesArr.length;
        } catch (e) { }
      }
      try { await rest('items', { method: 'POST', body: row }); S.items.push(row); } catch (e) { skipped++; }
    }
    progress(null);
    await loadAll(); refreshLists();
    toast('اكتملت الاستعادة. أُضيف ' + (n - skipped) + ' عنصر', 4000);
    logActivity('استعادة نسخة', (n - skipped) + ' عنصر');
  } catch (e) { progress(null); toast('ما تمت الاستعادة: ' + e.message, 5000); }
}

/* ---------------- Google sign-in ---------------- */
const OAUTH_REDIRECT = () => location.origin + location.pathname;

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

async function googleSignIn() {
  const url = API + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(OAUTH_REDIRECT());
  location.href = url;
}

async function linkGoogle() {
  try {
    await ensureToken();
    const r = await fetch(API + '/auth/v1/user/identities/authorize?provider=google&redirect_to=' + encodeURIComponent(OAUTH_REDIRECT()), {
      headers: { apikey: KEY, Authorization: 'Bearer ' + S.session.access_token }
    });
    const d = await r.json();
    if (!r.ok || !d.url) throw new Error(d.msg || d.message || 'تعذر بدء الربط');
    location.href = d.url;
  } catch (e) { toast('ما قدرنا نربط: ' + e.message, 4200); }
}

/* ---------------- auth UI ---------------- */
let authMode = 'signin';
function setAuthMode(mode) {
  authMode = mode;
  $('#auth-title').textContent = mode === 'signup' ? 'إنشاء حساب' : 'دخول';
  $('#auth-submit').textContent = mode === 'signup' ? 'إنشاء الحساب' : 'دخول';
  $('#f-name').hidden = mode !== 'signup';
  $('#f-pass2').hidden = mode !== 'signup';
  $('#auth-switch').textContent = mode === 'signup' ? 'عندي حساب — دخول' : 'إنشاء حساب جديد';
  $('#in-pass').setAttribute('autocomplete', mode === 'signup' ? 'new-password' : 'current-password');
  $('#auth-hint').textContent = mode === 'signup' ? '٨ أحرف على الأقل. مافيه تأكيد بريد — الحساب يشتغل فوراً.' : '';
  $('#recover-box').hidden = true;
  show('auth');
}
async function doAuth(ev) {
  ev.preventDefault();
  const email = $('#in-email').value.trim(), pass = $('#in-pass').value, name = $('#in-name').value.trim();
  if (!email || !pass) return;
  if (authMode === 'signup') {
    if (pass.length < 8) return toast('كلمة المرور ٨ أحرف على الأقل');
    if (pass !== $('#in-pass2').value) return toast('كلمتا المرور ما تتطابق');
  }
  $('#auth-submit').disabled = true; progress(30, 'جارٍ الاتصال…');
  try {
    if (authMode === 'signup') await signUp(email, pass, name || email.split('@')[0]);
    else await signIn(email, pass);
    progress(null);
    if (hasLock()) lockApp(); else { show('home'); toast('أهلاً ' + ((S.profile && S.profile.name) || '')); }
  } catch (e) {
    progress(null);
    const m = /invalid login/i.test(e.message) ? 'البريد أو كلمة المرور غلط' : /already registered/i.test(e.message) ? 'البريد مسجّل — جرّب الدخول' : e.message;
    toast(m, 4200); $('#auth-hint').textContent = m;
  } finally { $('#auth-submit').disabled = false; }
}

/* ---------------- wiring ---------------- */
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', t === 'light' ? '#f4f6fc' : '#0a1122');
  LS.set('mm_theme', t);
}
function wire() {
  document.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) {
      const dest = go.dataset.go;
      if (dest === 'signup') setAuthMode('signup');
      else if (dest === 'signin') setAuthMode('signin');
      else if (dest === 'welcome') show('welcome');
      else if (dest === 'settings') show('settings');
      else if (dest === 'library') show('library');
      else if (dest === 'trash') show('trash');
      return;
    }
    const tab = e.target.closest('[data-tab]');
    if (tab) { show(tab.dataset.tab); return; }
    const add = e.target.closest('[data-add]');
    if (add) { openAdd(add.dataset.add); return; }
  });
  $('#btn-add').onclick = () => openSheet('sheet-add');
  $('#sheet-backdrop').onclick = closeSheets;
  $('#auth-form').addEventListener('submit', doAuth);
  $('#auth-switch').onclick = () => setAuthMode(authMode === 'signin' ? 'signup' : 'signin');
  $('#auth-forgot').onclick = async () => {
    const email = $('#in-email').value.trim();
    if (!email) return toast('اكتب بريدك أولاً');
    try { await api('/auth/v1/recover', { method: 'POST', auth: false, body: { email } }); toast('أرسلنا رابط الاستعادة على بريدك', 4000); }
    catch (e) { toast('ما قدرنا نرسل: ' + e.message, 4000); }
  };
  $('#btn-recover').onclick = () => toast('الاستعادة تتم من رابط البريد');
  $('#edit-form').addEventListener('submit', saveItem);
  $('#btn-edit-cancel').onclick = closeSheets;
  $('#btn-pick-file').onclick = () => $('#e-file').click();
  $('#e-file').onchange = () => {
    const f = $('#e-file').files[0]; if (!f) return;
    if (f.size > MAX_FILE) { toast('الملف أكبر من 50 ميجا'); $('#e-file').value = ''; return; }
    S.pendingFile = f; $('#e-file-name').textContent = f.name + ' · ' + bytes(f.size);
  };
  $('#btn-new-folder').onclick = newFolder;
  $('#sort').onchange = (e) => { S.sort = e.target.value; renderLibrary(); };
  $('#btn-empty-trash').onclick = emptyTrash;
  $('#search').addEventListener('input', (e) => {
    S.query = e.target.value.trim();
    $('#btn-clear-search').hidden = !S.query;
    if (!S.query) { refreshLists(); return; }
    const q = S.query.toLowerCase();
    const hits = activeItems().filter(i =>
      (i.title || '').toLowerCase().includes(q) || (i.body || '').toLowerCase().includes(q) ||
      (i.url || '').toLowerCase().includes(q) || (i.file_name || '').toLowerCase().includes(q) ||
      (i.tags || []).join(' ').toLowerCase().includes(q) || (i.secret_hint || '').toLowerCase().includes(q));
    S.route = 'home';
    $$('.tab').forEach(s => { s.hidden = s.dataset.screen !== 'home'; });
    const rec = $('#home-recent'); rec.innerHTML = '';
    hits.forEach(i => rec.appendChild(itemRow(i)));
    if (!hits.length) rec.appendChild(el('div', 'empty', 'ما لقينا شيء بهذا البحث.'));
  });
  $('#btn-clear-search').onclick = () => { $('#search').value = ''; S.query = ''; $('#btn-clear-search').hidden = true; refreshLists(); };
  $('#btn-google').onclick = googleSignIn;
  $('#btn-link-google').onclick = linkGoogle;
  $('#btn-lang').onclick = () => toggleLang();
  $('#btn-theme').onclick = async () => {
    const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(t); renderSettings();
    try { await rest('profiles', { method: 'PATCH', filters: 'id=eq.' + S.user.id, body: { theme: t } }); S.profile.theme = t; saveCache(); } catch { }
  };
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
  $('#btn-bio').onclick = enrollBiometric;
  $('#btn-biometric').onclick = biometricUnlock;
  $('#btn-lock-out').onclick = () => signOut();
  $('#btn-vault-key').onclick = () => { $('#vk-pass').value = ''; openSheet('sheet-vaultkey'); $('#btn-vk-save').onclick = () => { S.vaultKey = $('#vk-pass').value; closeSheets(); toast('مفتاح الخزنة جاهز لهذه الجلسة'); }; $('#btn-vk-cancel').onclick = closeSheets; };
  $('#btn-export').onclick = exportBackup;
  $('#btn-backup-quick').onclick = exportBackup;
  $('#btn-import').onclick = () => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.zip';
    inp.onchange = () => importBackup(inp.files[0]); inp.click();
  };
  $('#btn-devices').onclick = showDevices;
  $('#btn-activity').onclick = showActivity;
  $('#btn-signout').onclick = () => { if (confirm('تسجيل الخروج؟')) signOut(); };
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, touchActivity, { passive: true }));
  window.addEventListener('online', () => { S.online = true; toast('رجع الاتصال'); loadAll().catch(() => { }); });
  window.addEventListener('offline', () => { S.online = false; setSync('off', 'بدون اتصال'); });
}

/* ---------------- boot ---------------- */
async function boot() {
  applyTheme(LS.get('mm_theme', 'dark'));
  const fromOAuth = parseAuthHash();
  if (fromOAuth && fromOAuth.error) { setTimeout(() => toast('تعذر الدخول بجوجل: ' + fromOAuth.error, 6000), 800); }
  else if (fromOAuth && fromOAuth.access_token) {
    setSession({ access_token: fromOAuth.access_token, refresh_token: fromOAuth.refresh_token, expires_at: fromOAuth.expires_at, user: {} });
    try {
      const me = await api('/auth/v1/user', {});
      S.user = { id: me.id, email: me.email };
      S.session.user = S.user;
      setSession(S.session);
    } catch (e) { /* fall through to the normal path */ }
  }
  S.lang = LS.get('mm_lang', 'ar');
  if (S.lang === 'en') setTimeout(() => applyLang('en'), 400);
  $('#app-version') && ($('#app-version').textContent = VERSION);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  wire();
  setTimeout(() => $('#boot').classList.add('hide'), 400);
  if (!API || !KEY) { show('welcome'); toast('الإعدادات ناقصة (config.js)'); return; }
  if (S.session) {
    S.user = S.session.user;
    const ok = await ensureToken();
    if (!ok) { show('welcome'); return; }
    try {
      await loadAll();
      if (hasLock()) lockApp(); else show('home');
      return;
    } catch (e) { show('welcome'); toast('تعذر التحميل — سجّل الدخول من جديد'); return; }
  }
  show('welcome');
}
document.addEventListener('DOMContentLoaded', boot);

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
