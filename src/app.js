const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
const fmtSize = (n) => n > 1e9 ? (n/1e9).toFixed(1)+' GB' : n > 1e6 ? (n/1e6).toFixed(1)+' MB' : n > 1e3 ? (n/1e3).toFixed(0)+' KB' : n+' B';
const fmtDate = (t) => t ? new Date(t).toLocaleDateString('ja-JP') : '-';
let state = { root:'', projects:[], view:'dash', sel:null, sort:'updated', aliases:{}, descs:{}, order:{ mode:'manual', orders:{} }, pins:[], ui:{ recents:[], last:null, expanded:[], recentClosed:false, side:300, sort:'updated', sortDir:'desc' } };
const titleCache = {};
const hdescCache = {}; // index.html の meta description(一覧のフォールバック用)
// ディスク使用量は du で数えるので数秒かかる。先に画面を出し、数え終わったらサイズ(合計・一覧・並べ替え)を差し替える。
async function loadDisk() {
  state.diskDone = false;
  const m = await window.dev.diskSizes();
  const known = new Set(state.projects.map((p) => p.path));
  state.projects.forEach((p) => { if (p.path in m.sizes) p.size = m.sizes[p.path]; });
  // その他 = 直下のファイル・隠しフォルダ + 除外名のフォルダ(build など、一覧に出ないもの)
  state.other = m.other + Object.entries(m.sizes).filter(([k]) => !known.has(k)).reduce((a, [, v]) => a + v, 0);
  state.diskDone = true; render();
}
// 表示名: 別名があればそれ、なければフォルダ名(実体)
// 別名 > index.html の <title> > フォルダ名 の順
const shown = (p) => state.aliases[p] || titleCache[p] || '';
const disp = (p, name) => shown(p) || name;
const dispHtml = (p, name) => shown(p) ? `${esc(shown(p))} <span class="mut real">${esc(name)}</span>` : esc(name);

// ---- ブラウザ風ナビゲーション(戻る / 再読み込み) ----
const nav = { h: [], i: -1 };
let cur = { reveal: null, toggle: null, tab: null };
// 表示枠(iframe)の中の履歴の深さ(main がブラウザのセッション履歴から数えて通知)。深さ>0 なら、まず枠の中で戻る。
let fh = { depth: 0 };
const fhBack = () => fh.depth > 0 && cur.tab === '表示' && !!$('#fr');
window.dev.onFrameDepth((n) => { fh.depth = n; pushCtx(); });
// JavaScript の実行可否はメニュー(表示 / 右クリック)から切り替える。main が状態を持ち、ここへ通知する。
window.dev.onJs((v) => { jsOn = v; if (cur.tab === '表示' && cur.refresh) cur.refresh(); });
window.dev.onOpenMd((p) => openFile({ name: baseName(p), path: p }));
const isMac = /^Mac/.test(navigator.platform);
document.documentElement.classList.toggle('mac', isMac);
const FM = isMac ? 'Finder' : 'エクスプローラー';
let aliasTarget = null; // 右クリックしたツリー行(フォルダ)
function pushCtx() {
  window.dev.ctxState({ canBack: nav.i > 0 || fhBack(), source: cur.toggle ? (cur.tab === 'ソース' ? 'hide' : 'show') : null, reveal: !!cur.reveal, alias: !!(aliasTarget || cur.alias), desc: !!cur.desc && !aliasTarget, pin: pinState(), claude: !!claudePath(), edit: !!cur.edit, js: cur.tab === '表示' && !!cur.htmlPath });
  $('#back').disabled = !(nav.i > 0 || fhBack());
}
// 固定の対象: 右クリックしたツリーの最上位行、無ければ表示中のプロジェクト
function pinPath() {
  if (aliasTarget) return aliasTarget.row.dataset.top === '1' ? aliasTarget.row.dataset.path : null;
  return cur.desc || null;
}
function pinState() { const p = pinPath(); return p ? (state.pins.includes(p) ? 'unpin' : 'pin') : null; }
async function pinAction() {
  const p = pinPath(); if (!p) return;
  state.pins = await window.dev.setPins(state.pins.includes(p) ? state.pins.filter((x) => x !== p) : [...state.pins, p]);
  renderTree(); pushCtx();
}
// Claude Code を開く対象: 右クリックしたツリーのフォルダ行、無ければ表示中のプロジェクト
function claudePath() {
  if (aliasTarget) return aliasTarget.row.dataset.dir === '1' ? aliasTarget.row.dataset.path : null;
  return cur.alias || null;
}
let watching = null, termDir = null; // termDir: 直前にターミナルへ知らせたフォルダ
function setCur(c) {
  const w = c.watch || null;
  if (w !== watching) { watching = w; window.dev.watch(w); }
  cur = c; aliasTarget = null; pushCtx();
  // ターミナルの対象: 表示中のプロジェクト / フォルダ、ファイルなら置かれているフォルダ(ダッシュボードでは直前のまま)
  const dir = c.alias || (c.reveal && c.reveal !== state.root ? dirOf(c.reveal) : null);
  if (dir && dir !== termDir) { termDir = dir; window.dev.termTarget(dir); } // タブ切り替えや再描画では知らせ直さない
}
// 右クリック直前に、別名の対象(ツリーのフォルダ行、無ければ表示中のプロジェクト)を決める
function markTarget(ev) {
  const row = ev.target.closest && ev.target.closest('#tree .node');
  aliasTarget = row && row.dataset.dir === '1' ? { row } : null;
  pushCtx();
}
document.addEventListener('mousedown', (ev) => { if (ev.button === 2 || (isMac && ev.ctrlKey)) markTarget(ev); }, true);
document.addEventListener('contextmenu', markTarget, true);
window.addEventListener('blur', () => { aliasTarget = null; pushCtx(); }); // HTML表示枠へフォーカスが移ったら解除
function aliasAction() {
  if (aliasTarget && aliasTarget.row) { aliasTarget.row.ondblclick({ stopPropagation() {} }); return; }
  const p = cur.alias, name = cur.aliasName;
  if (p && $('#ttl')) editAlias($('#ttl'), p, name, () => { renderTree(); _openProject(p); });
}
function go(fn) {
  const last = nav.h[nav.i];
  if (fn.key && last && last.key === fn.key) { setCur({}); termDir = null; fn(); return; }
  nav.h = nav.h.slice(0, nav.i + 1); nav.h.push(fn); nav.i++; setCur({}); termDir = null; fn(); }
function goBack() {
  if (fhBack()) { window.dev.frameBack(); return; }  // 枠の中のページ履歴が先
  if (nav.i > 0) { nav.i--; setCur({}); termDir = null; nav.h[nav.i](); } }
// 再読み込み = 読み込みフォルダを再スキャンし(新規 index.html / favicon / フォルダの増減を反映)、表示中の画面を描き直す
async function goReload() {
  const fn = nav.h[nav.i]; if (!fn) return;
  const btn = $('#rel'); if (btn.disabled) return;
  btn.disabled = true; btn.classList.add('spin');
  try {
    const r = await window.dev.scan();
    state.root = r.root; state.projects = r.projects; loadDisk();
    for (const k of Object.keys(favCache)) delete favCache[k];
    for (const k of Object.keys(titleCache)) delete titleCache[k]; // <title> の変更も反映する
    for (const k of Object.keys(hdescCache)) delete hdescCache[k];
    renderTree();
    if (cur.watch && cur.tab === '表示' && $('#fr')) window.dev.frameReload();  // 枠の中のページを開いたまま読み直す
    else { setCur({}); await fn(); }
    loadFavicons();
  } catch (err) {
    console.error('reload failed', err);
  } finally { btn.disabled = false; btn.classList.remove('spin'); }
}
const homeEntry = (v) => { const f = () => _setView(v); f.home = true; f.key = 'v:' + v; return f; };

// ---- 説明(最上位フォルダ用) ----
function descHtml(p) {
  const d = state.descs[p];
  // 説明がなければ何も出さない(編集は「⋮」または右クリックの「説明を編集…」から)
  return `<div class="desc${d ? '' : ' empty'}" id="desc"><div class="descbody">${d ? esc(d) : ''}</div></div>`;
}
// 編集に入る: アイコン or 右クリック「説明を編集…」。外側クリックでは保存も破棄もしない(書きかけを失わない)。
function editDesc(p) {
  const box = $('#desc'); if (!box) return;
  if ($('#dta')) { $('#dta').focus(); return; }
  box.classList.remove('empty');
  box.innerHTML = `<div style="flex:1"><textarea id="dta" rows="4" placeholder="このフォルダの説明(${isMac ? 'Cmd' : 'Ctrl'}+Enterで保存 / Escで取消)"></textarea><div class="mt"><button id="dsv">保存</button> <button id="dcn">取消</button></div></div>`;
  const ta = $('#dta'); ta.value = state.descs[p] || ''; ta.focus();
  const done = () => { box.outerHTML = descHtml(p); bindDesc(p); };
  const save = async () => { state.descs = await window.dev.setDesc(p, ta.value); done(); };
  $('#dsv').onclick = save; $('#dcn').onclick = done;
  ta.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && window.plat.isMod(isMac, ev.metaKey, ev.ctrlKey)) save(); else if (ev.key === 'Escape') done(); };
}
function bindDesc() {} // 編集の入口は「⋮」と右クリックメニュー
const KEBAB = '<button class="kebab" id="kb" title="メニュー(説明の編集 / エディタで開く など)">⋮</button>';
$('#view').addEventListener('click', (ev) => {
  const b = ev.target.closest && ev.target.closest('#kb'); if (!b) return;
  const r = b.getBoundingClientRect(); window.dev.popupMenu(r.left, r.bottom);
});

// その場で別名を編集する(Enterで保存 / Escで取消 / 空で別名を解除)
function editAlias(el, p, name, done) {
  const inp = document.createElement('input');
  inp.className = 'aliasin'; inp.value = state.aliases[p] || ''; inp.placeholder = name;
  const was = el.draggable; el.draggable = false;
  el.replaceChildren(inp); inp.focus(); inp.select();
  let fin = false;
  const end = async (save) => { if (fin) return; fin = true; if (save) state.aliases = await window.dev.setAlias(p, inp.value); el.draggable = was; done(); };
  inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && !ev.isComposing) end(true); else if (ev.key === 'Escape') end(false); };
  inp.onclick = (ev) => ev.stopPropagation(); inp.ondblclick = (ev) => ev.stopPropagation();
  inp.onblur = () => end(true);
}

async function load() {
  $('#view').innerHTML = '<p class="mut">スキャン中…</p>';
  state.aliases = await window.dev.aliases();
  state.descs = await window.dev.descs();
  state.order = await window.dev.order();
  state.pins = await window.dev.pins();
  state.ui = await window.dev.ui();
  applySide(state.ui.side);
  const r = await window.dev.scan();
  state.root = r.root; state.projects = r.projects;
  renderTree(); render(); loadFavicons();
  loadDisk();
  restoreLast();
}

// ---- 画面状態(最近 / 前回の続き / ツリー展開) ----
const saveUi = () => window.dev.setUi(state.ui);
function record(e) {
  const it = { path: e.path, name: e.name, dir: !!e.dir };
  state.ui.recents = [it, ...state.ui.recents.filter((r) => r.path !== it.path)].slice(0, 10);
  state.ui.last = it; saveUi(); renderRecents();
}
// 内蔵ターミナルで Claude Code / Codex を実行中のフォルダ。一覧の行に印を付ける(一覧は作り直さず、開閉や選択を保つ)。
let runningList = [];
const TOOL_NAMES = { claude: 'Claude Code', codex: 'Codex' };
function markRun(row) {
  const { here, inside } = window.plat.runMark(row.dataset.path, runningList);
  const tools = here.length ? here : inside;
  row.classList.toggle('run', here.length > 0);
  row.classList.toggle('runin', !here.length && inside.length > 0);
  // 説明は行のツールチップに足す(元の文は覚えておき、終了したら戻す)
  if (row.dataset.tip === undefined) row.dataset.tip = row.title;
  row.title = row.dataset.tip + (tools.length ? '\n' + (here.length ? '' : '中のフォルダで ') + tools.map((t) => TOOL_NAMES[t] || t).join(' / ') + ' 実行中' : '');
}
function setRunning(list) {
  runningList = list || [];
  document.querySelectorAll('#tree .node[data-path]').forEach(markRun);
}
function renderRecents() {
  const box = $('#recentlist'); if (!box) return;
  box.innerHTML = '';
  state.ui.recents.slice(0, 8).forEach((r) => {
    const d = document.createElement('div'); d.className = 'node recent';
    const name = r.dir ? disp(r.path, r.name) : r.name;
    d.innerHTML = `<span class="arw">·</span><span class="lbl">${esc(name)}</span>`;
    d.title = r.path;
    if (r.dir) { d.dataset.path = r.path; markRun(d); }
    d.onclick = () => (r.dir ? openProject(r.path) : openFile(r));
    box.appendChild(d);
  });
}
function restoreLast() {
  const l = state.ui.last; if (!l) return;
  if (l.dir) { if (state.projects.some((p) => p.path === l.path)) openProject(l.path); }
  else openFile(l);
}
const setExpanded = (key, on) => {
  const s = new Set(state.ui.expanded); on ? s.add(key) : s.delete(key);
  state.ui.expanded = [...s]; saveUi();
};

// 並び順: 'manual'=保存した順(未登録は末尾に既定順)、'name'=A-Z(将来の切替用)
function sortSiblings(parent, items) {
  if (state.order.mode === 'name') return [...items].sort((a, b) => a.name.localeCompare(b.name));
  const idx = new Map((state.order.orders[parent] || []).map((p, i) => [p, i]));
  const rank = (it) => (idx.has(it.path) ? idx.get(it.path) : Infinity);
  return items.map((it, n) => ({ it, n })).sort((x, y) => (rank(x.it) === rank(y.it) ? x.n - y.n : rank(x.it) - rank(y.it))).map((o) => o.it);
}

// ドラッグ&ドロップでの入れ替え(同じ親フォルダの中だけ。検索中は無効)
let drag = null;
const clearDrop = () => document.querySelectorAll('.dropbefore,.dropafter,.hot').forEach((n) => n.classList.remove('dropbefore', 'dropafter', 'hot'));
// 「すべて」から固定へ追加(または固定内の位置へ移動)。target が null なら末尾。
async function pinInsert(path, target, after) {
  const rest = state.pins.filter((x) => x !== path);
  const at = target ? Math.max(0, rest.indexOf(target)) + (after ? 1 : 0) : rest.length;
  rest.splice(at, 0, path);
  state.pins = await window.dev.setPins(rest);
  renderTree();
}
const fromAll = () => drag && drag.parent === '__all__';
const pkey = (row) => (row.dataset.sect === 'pin' ? '__pin__' : dirOf(row.dataset.path));
const isUpper = (ev, row) => ev.clientY - row.getBoundingClientRect().top < row.clientHeight / 2;
function setupDnD(row, wrap) {
  row.draggable = true;
  row.ondragstart = (ev) => {
    if ($('#q').value.trim()) { ev.preventDefault(); return; } // 検索中は不可
    // A-Z一覧の最上位行は「固定への追加」専用(一覧内の並べ替えは不可)
    drag = { wrap, path: row.dataset.path, parent: row.dataset.top === '1' && row.dataset.sect === 'all' ? '__all__' : pkey(row) };
    ev.dataTransfer.effectAllowed = 'copyMove'; ev.dataTransfer.setData('text/plain', row.dataset.path);
    row.classList.add('dragging');
  };
  row.ondragend = () => { row.classList.remove('dragging'); clearDrop(); drag = null; };
  row.ondragover = (ev) => {
    if (fromAll() && row.dataset.sect === 'pin') { ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer.dropEffect = 'copy'; clearDrop(); row.classList.add(isUpper(ev, row) ? 'dropbefore' : 'dropafter'); return; }
    if (!drag || drag.wrap === wrap || drag.parent !== pkey(row)) return;
    ev.preventDefault(); clearDrop(); row.classList.add(isUpper(ev, row) ? 'dropbefore' : 'dropafter');
  };
  row.ondragleave = () => row.classList.remove('dropbefore', 'dropafter');
  row.ondrop = async (ev) => {
    if (fromAll() && row.dataset.sect === 'pin') { ev.preventDefault(); ev.stopPropagation(); const up = isUpper(ev, row), p = drag.path; clearDrop(); await pinInsert(p, row.dataset.path, !up); return; }
    if (!drag || drag.wrap === wrap || drag.parent !== pkey(row)) return;
    ev.preventDefault();
    const list = wrap.parentElement, parent = drag.parent;
    list.insertBefore(drag.wrap, isUpper(ev, row) ? wrap : wrap.nextSibling);
    clearDrop();
    const paths = [...list.children].map((w) => w.firstChild.dataset.path);
    if (parent === '__pin__') state.pins = await window.dev.setPins(paths);
    else state.order = await window.dev.setOrder(parent, paths);
  };
}

function renderTree() {
  const q = $('#q').value.trim().toLowerCase();
  const box = $('#tree'); box.innerHTML = '';
  const match = (p) => !q || p.name.toLowerCase().includes(q) || disp(p.path, '').toLowerCase().includes(q) || (state.descs[p.path] || hdescCache[p.path] || '').toLowerCase().includes(q);
  const head = (t) => { const h = document.createElement('div'); h.className = 'sech'; h.textContent = t; return h; };
  // 上部: 固定したフォルダ(手動順 / ドラッグで並べ替え)
  box.appendChild(head('固定'));
  const pinList = document.createElement('div'); pinList.id = 'pinlist';
  state.pins.map((path) => state.projects.find((p) => p.path === path)).filter((p) => p && match(p))
    .forEach((p) => pinList.appendChild(makeNode({ name:p.name, path:p.path, dir:true, top:p }, true, 'pin')));
  box.appendChild(pinList);
  let hint = null;
  if (!state.pins.length) { hint = document.createElement('div'); hint.className = 'hint'; hint.textContent = '右クリック、または「すべて」からドラッグして固定'; box.appendChild(hint); }
  // 固定エリアの空きにドロップすると末尾へ追加
  [pinList, hint, box.firstChild].filter(Boolean).forEach((el) => {
    el.ondragover = (ev) => { if (!fromAll()) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; clearDrop(); (hint || pinList).classList.add('hot'); };
    el.ondrop = async (ev) => { if (!fromAll()) return; ev.preventDefault(); const p = drag.path; clearDrop(); await pinInsert(p, null, false); };
  });
  // 「最近」は見出しのクリックで開閉(状態は保存)。閉じていても履歴は貯め続ける。
  const rh = head(''); rh.classList.add('fold-h'); rh.title = 'クリックで開閉';
  const rl = document.createElement('div'); rl.id = 'recentlist';
  const paint = () => { const c = state.ui.recentClosed; rh.textContent = (c ? '▸ ' : '▾ ') + '最近'; rl.hidden = c; };
  rh.onclick = () => { state.ui.recentClosed = !state.ui.recentClosed; saveUi(); paint(); };
  paint(); box.appendChild(rh); box.appendChild(rl); renderRecents();
  // 下部: 全フォルダ(A-Z 固定)
  box.appendChild(head('すべて'));
  state.projects.filter(match).sort((a, b) => a.name.localeCompare(b.name))
    .forEach((p) => box.appendChild(makeNode({ name:p.name, path:p.path, dir:true, top:p }, true, 'all')));
}

// フォルダ印の位置は1つ: favicon があればそれ、なければフォルダ(青=Konoha対応(index.html あり) / 灰=非対応)。黄の点=README あり。
const favCache = {};
const FOLDER_SVG = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor"/></svg>';
function folderIcon(p) {
  const fav = p.hasIndexHtml && favCache[p.path];
  const tip = (p.hasIndexHtml ? 'Konoha対応(index.html あり)' : '非対応') + (p.hasReadme ? ' / README あり' : '');
  return `<span class="fold ${p.hasIndexHtml ? 'blue' : 'gray'}${p.hasReadme ? ' rd' : ''}" title="${tip}">${fav ? `<img class="fav" src="${esc(fav)}">` : FOLDER_SVG}</span>`;
}
async function loadFavicons() {
  await Promise.all(state.projects.filter((p) => p.hasIndexHtml && !(p.path in favCache)).map(async (p) => {
    favCache[p.path] = await window.dev.favicon(p.path);
  }));
  await Promise.all(state.projects.filter((p) => p.hasIndexHtml && !(p.path in titleCache)).map(async (p) => {
    const t = await window.dev.title(p.path);
    titleCache[p.path] = t && t !== p.name ? t : '';
  }));
  await Promise.all(state.projects.filter((p) => p.hasIndexHtml && !(p.path in hdescCache)).map(async (p) => {
    hdescCache[p.path] = (await window.dev.htmlDesc(p.path)) || '';
  }));
  renderTree(); render();
}

function makeNode(e, top, sect) {
  const wrap = document.createElement('div');
  const row = document.createElement('div');
  row.className = 'node'; row.dataset.dir = e.dir ? '1' : '0'; row.dataset.path = e.path; row.dataset.top = top ? '1' : '0'; row.dataset.sect = sect || '';
  const icon = () => (e.top ? folderIcon(e.top) : e.dir ? folderIcon({}) : '');
  // ▸/▾ だけが展開トグル。タイトルのクリックは「開く」だけ。
  const label = (open) => `<span class="arw">${e.dir ? (open ? '▾' : '▸') : '·'}</span>${icon()}<span class="lbl">${dispHtml(e.path, e.name)}</span>`;
  row.innerHTML = label(false); row.title = e.dir ? e.path + '(ダブルクリックで別名 / ドラッグで並べ替え)' + (state.descs[e.path] ? '\n' + state.descs[e.path] : '') : e.path;
  row.ondblclick = (ev) => { if (!e.dir) return; ev.stopPropagation(); editAlias(row, e.path, e.name, () => { row.innerHTML = label(open); if (top) { renderTree(); render(); } }); };
  let kids = null, open = false;
  const ekey = top ? (sect || '') + '|' + e.path : e.path;
  const setOpen = async (v) => {
    if (v && !kids) {
      kids = document.createElement('div'); kids.className = 'kids'; wrap.appendChild(kids);
      sortSiblings(e.path, await window.dev.listDir(e.path)).forEach((c) => kids.appendChild(makeNode(c, false)));
    }
    open = v; if (kids) kids.hidden = !open;
    row.innerHTML = label(open);
  };
  row.onclick = async (ev) => {
    ev.stopPropagation();
    document.querySelectorAll('.node.sel').forEach((n) => n.classList.remove('sel'));
    row.classList.add('sel');
    if (e.dir && ev.target.closest('.arw')) { await setOpen(!open); setExpanded(ekey, open); }
    else if (e.dir) { if (top) openProject(e.path); window.dev.termTarget(e.path); }
    else openFile(e);
  };
  wrap.appendChild(row);
  markRun(row);
  setupDnD(row, wrap);
  if (e.dir && state.ui.expanded.includes(ekey)) setOpen(true);
  return wrap;
}

const setView = (v) => go(homeEntry(v));
function _setView(v) {
  state.view = v; state.sel = null;
  document.querySelectorAll('#tabs button[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  render();
}

function render() {
  if (state.sel) return;
  setCur({ reveal: state.root });
  const v = state.view;
  if (v === 'find') { searchView(); return; }
  $('#view').innerHTML = v === 'dash' ? dashboard() : timeline();
  bindRows();
}

// ---- 全文検索(md / txt / html) ----
const fts = { q: '', res: null, seq: 0, busy: false, sort: 'date' };
const FSORT = { date: ['投稿日順', (a, b) => (b.date ?? b.mtime) - (a.date ?? a.mtime)], mtime: ['更新日順', (a, b) => b.mtime - a.mtime], hits: ['ヒット数順', (a, b) => b.hits - a.hits || (b.date ?? b.mtime) - (a.date ?? a.mtime)] };
function hitHtml(h, ts) {
  const re = ts.length ? new RegExp('(' + ts.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi') : null;
  const mark = (s) => re ? s.split(re).map((x, i) => i % 2 ? `<mark>${esc(x)}</mark>` : esc(x)).join('') : esc(s);
  return `<div class="hit" data-hp="${esc(h.path)}" data-hn="${esc(h.name)}"><div class="hh"><span class="hd${h.date ? '' : ' mut'}" title="${h.date ? 'フロントマターの投稿日' : '投稿日なし(ファイルの更新日)'}">${fmtDate(h.date ?? h.mtime)}</span><b>${esc(h.head || h.name)}</b><span class="mut hr">${esc(h.rel)}${h.hits > 1 ? ` ・ ${h.hits}件` : ''}</span></div><div class="hs">${mark(h.snippet)}</div></div>`;
}
function searchView() {
  const r = fts.res, ts = fts.q.toLowerCase().split(/\s+/).filter(Boolean);
  const status = fts.busy ? '検索中…' : !r ? '' : `${r.total > r.results.length ? `${r.total}件中 新しい${r.results.length}件` : `${r.results.length}件`}${r.truncated ? '(走査を打ち切り・語を足して絞り込めます)' : ''} ・ ${r.scanned}ファイルを走査 ・ ${r.ms}ms`;
  $('#view').innerHTML = `<div class="sbar"><input id="fqi" placeholder="全文検索(md / txt / html。空白区切りで AND)" value="${esc(fts.q)}"><button id="fqb">検索</button><select id="fqo" title="並び順">${Object.entries(FSORT).map(([k, [n]]) => `<option value="${k}"${fts.sort === k ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
    <div class="mut" id="fqs" style="margin:6px 0 10px">${status || '読み込みフォルダ配下を検索します(新しい順)。'}</div>
    <div id="fqr">${r ? (r.results.length ? [...r.results].sort(FSORT[fts.sort][1]).map((h) => hitHtml(h, ts)).join('') : '<p class="mut">見つかりませんでした</p>') : ''}</div>`;
  const inp = $('#fqi');
  const go = async () => {
    fts.q = inp.value.trim(); const my = ++fts.seq;
    if (!fts.q) { fts.res = null; searchView(); return; }
    fts.busy = true; $('#fqs').textContent = '検索中…';
    let res = null; try { res = await window.dev.search(fts.q); } catch (err) { console.error('search failed', err); }
    if (my !== fts.seq) return; // 新しい検索が始まっていたら捨てる
    fts.busy = false; fts.res = res || { results: [], scanned: 0, truncated: false, ms: 0 };
    if (state.view === 'find' && !state.sel) searchView();
  };
  inp.onkeydown = (ev) => { if (ev.key === 'Enter' && !ev.isComposing) go(); };
  $('#fqb').onclick = go;
  $('#fqo').onchange = (ev) => { fts.sort = ev.target.value; searchView(); };
  document.querySelectorAll('.hit').forEach((el) => el.onclick = () => openFile({ name: el.dataset.hn, path: el.dataset.hp }));
  if (!r) inp.focus();
}

function bindRows() {
  document.querySelectorAll('rect[data-d]').forEach((el) => el.onclick = () => { tlDay = el.dataset.d; render(); });
  document.querySelectorAll('[data-p]').forEach((el) => el.onclick = () => openProject(el.dataset.p));
  document.querySelectorAll('th[data-s]').forEach((el) => el.onclick = () => {
    const k = el.dataset.s, d = state.ui.sortDir;
    // 同じ列をもう一度押すと昇降が反転。別の列は、名前だけ昇順・他は降順(大きい/新しい順)から。
    if (state.ui.sort === k) state.ui.sortDir = d === 'asc' ? 'desc' : 'asc'; else { state.ui.sort = k; state.ui.sortDir = k === 'name' ? 'asc' : 'desc'; }
    saveUi(); render();
  });
}

function dashboard() {
  const P = state.projects;
  if (!P.length) return `<h2>フォルダがまだありません</h2><p>読み込み元: <code>${esc(state.root)}</code></p>
    <p class="mut">このフォルダの中にプロジェクト(フォルダ)を置くと、ここに並びます。別のフォルダを見たいときは、メニューの「ファイル → Konoha で見るフォルダを選ぶ…」から選べます。</p>`;
  const withReadme = P.filter((p) => p.hasReadme).length, withClaude = P.filter((p) => p.hasClaudeMd).length;
  const total = P.reduce((a, p) => a + p.size, 0) + (state.diskDone ? state.other || 0 : 0);
  const { sort: sk, sortDir: sd } = state.ui;
  const val = { name: (p) => disp(p.path, p.name), started: (p) => p.started || 0, updated: (p) => p.updated || 0, size: (p) => p.size, files: (p) => p.fileCount }[sk] || ((p) => p.updated || 0);
  const sorted = [...P].sort((a, b) => { const x = val(a), y = val(b); const c = typeof x === 'string' ? x.localeCompare(y, 'ja') : x - y; return sd === 'asc' ? c : -c; });
  const th = (k, t) => `<th data-s="${k}">${t}${sk === k ? (sd === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
  return `<div class="cards">
    <div class="card"><b>${P.length}</b><span>プロジェクト</span></div>
    <div class="card"><b>${withReadme}</b><span>README あり</span></div>
    <div class="card"><b>${withClaude}</b><span>CLAUDE.md あり</span></div>
    <div class="card" title="ディスク使用量(${FM} に近い値)。その他 = 直下のファイル・隠しフォルダ・一覧に出ない大型ツールのフォルダ"><b>${state.diskDone ? fmtSize(total) : '集計中…'}</b><span>合計サイズ${state.diskDone && state.other ? `(その他 ${fmtSize(state.other)} 含む)` : ''}</span></div></div>
    <h2>プロジェクト一覧</h2><table><tr>${th('name', '名前')}<th>説明</th>${th('started', '開始')}${th('updated', '更新')}${th('size', 'サイズ')}${th('files', 'ファイル')}</tr>
    ${sorted.map((p) => `<tr class="row" data-p="${esc(p.path)}"><td>${folderIcon(p)}${dispHtml(p.path, p.name)}</td><td class="dcol">${state.descs[p.path] ? esc(state.descs[p.path].split('\n')[0].slice(0, 60)) : hdescCache[p.path] ? `<span class="mut" title="index.html の meta description">${esc(hdescCache[p.path].slice(0, 60))}</span>` : ''}</td><td>${fmtDate(p.started)}</td><td>${fmtDate(p.updated)}</td><td>${fmtSize(p.size)}</td><td>${p.fileCount}${p.truncated?'+':''}</td></tr>`).join('')}</table>
    <p class="mut">読み込み元: ${esc(state.root)} ・ フォルダ: 青=Konoha対応(index.html あり) / 灰=非対応 / 黄の点=README あり。サイズは node_modules なども含むディスク使用量(${FM} に近い値)。「その他」は、直下のファイル・隠しフォルダ(.venv など)・一覧に出ないフォルダの合計。ファイル数は、除外: node_modules / .git / venv / 大型ツール等で、1プロジェクト ${2000} ファイルで打ち切り(+表示)。</p>`;
}

// GitHub 風の活動カレンダー: 全プロジェクトを合算した、日ごとの「更新されたファイル数」(直近約1年)。
const dkey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
let tlDay = null;
function timeline() {
  const per = {}; // 日 → { total, by: [[project, n]] }
  state.projects.forEach((p) => Object.entries(p.days || {}).forEach(([k, n]) => { const o = (per[k] ||= { total: 0, by: [] }); o.total += n; o.by.push([p, n]); }));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const start = new Date(today); start.setDate(start.getDate() - 52 * 7 - ((today.getDay() + 6) % 7)); // 53週ぶん・月曜始まり
  const vals = Object.values(per).map((o) => o.total).sort((a, b) => a - b);
  const q = (f) => vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * f))] : 1;
  const th = [q(0.25), q(0.5), q(0.75)];
  const lv = (n) => (!n ? 0 : n <= th[0] ? 1 : n <= th[1] ? 2 : n <= th[2] ? 3 : 4);
  const C = 13, CH = 20, G = 3, L = 28, T = 20; // セルは縦長(幅13 × 高さ20)
  let cells = '', months = '', lastM = -1, active = 0, total = 0;
  for (let w = 0; w < 53; w++) for (let d = 0; d < 7; d++) {
    const dt = new Date(start); dt.setDate(start.getDate() + w * 7 + d);
    if (dt > today) continue;
    const k = dkey(dt), o = per[k], n = o ? o.total : 0;
    if (n) { active++; total += n; }
    if (d === 0 && dt.getMonth() !== lastM && dt.getDate() <= 7) { lastM = dt.getMonth(); months += `<text x="${L + w * (C + G)}" y="12" class="tlm">${dt.getMonth() + 1}月</text>`; }
    cells += `<rect class="tlc l${lv(n)}${k === tlDay ? ' sel' : ''}" data-d="${k}" x="${L + w * (C + G)}" y="${T + d * (CH + G)}" width="${C}" height="${CH}" rx="2"><title>${k}(${'日月火水木金土'[dt.getDay()]}): ${n}ファイル更新</title></rect>`;
  }
  const wd = [0, 2, 4].map((d) => `<text x="0" y="${T + d * (CH + G) + 14}" class="tlm">${'月火水木金土日'[d]}</text>`).join('');
  const W = L + 53 * (C + G);
  const legend = [0, 1, 2, 3, 4].map((n) => `<span class="tlc l${n}" style="display:inline-block;width:12px;height:12px;border-radius:2px;vertical-align:-2px"></span>`).join(' ');
  const o = tlDay && per[tlDay];
  const detail = tlDay ? `<h2>${tlDay} <span class="mut">(${o ? o.total : 0}ファイル)</span></h2>` + (o ? o.by.sort((a, b) => b[1] - a[1]).map(([p, n]) =>
    `<span class="tag" data-p="${esc(p.path)}" title="${esc(p.name)}" style="cursor:pointer">${esc(disp(p.path, p.name))} <span class="mut">${n}</span></span>`).join('') : '<p class="mut">この日に更新されたファイルはありません</p>') : '<p class="mut">日付をクリックすると、その日に触ったプロジェクトが出ます</p>';
  return `<h2>この1年の作業量 <span class="mut">(${active}日 / ${total}ファイル更新)</span></h2>
    <svg width="100%" viewBox="0 0 ${W} ${T + 7 * (CH + G)}" style="max-width:${W * 1.6}px">${months}${wd}${cells}</svg>
    <p class="mut">少 ${legend} 多 　※各ファイルの「最終更新日」を数えたものです(コミット数ではありません)。同じファイルを何度編集しても1回、最後の日にだけ数えます。1プロジェクト2000ファイルで打ち切り。</p>
    <div id="tlday">${detail}</div>`;
}

// <読み込みフォルダ>/<プロジェクト>/… を konoha://<プロジェクトのホスト>/… に変換(そのプロジェクトの外は読めない)
const viewerUrl = (p) => {
  // Node returns native Windows paths with backslashes, while the view URL
  // mapping below uses URL-style forward slashes on every platform.
  const root = state.root.replace(/\\/g, '/').replace(/\/+$/, '');
  const full = p.replace(/\\/g, '/');
  if (!full.startsWith(root + '/')) return 'konoha://invalid/';
  const parts = full.slice(root.length + 1).split('/');
  if (parts.length === 1) return 'konoha://root/' + encodeURIComponent(parts[0]); // 読み込みフォルダ直下のファイル
  return 'konoha://' + hostFor(parts[0]) + '/' + parts.slice(1).map(encodeURIComponent).join('/');
};
let jsOn = true;

// ---- Markdown ビューア(marked で変換 → DOMPurify で無害化 → 相対パスを書き換え) ----
const { dirOf, baseName, resolveRel } = window.plat;
function renderMd(text, baseDir) {
  try { return renderMdUnsafe(text, baseDir); }
  catch (err) { return `<div class="md"><p class="mut">(Markdown の整形に失敗したため、そのまま表示します)</p><pre>${esc(text || '')}</pre></div>`; }
}
function renderMdUnsafe(text, baseDir) {
  const clean = DOMPurify.sanitize(marked.parse(text || '', { gfm: true }));
  const t = document.createElement('template'); t.innerHTML = clean;
  t.content.querySelectorAll('img[src]').forEach((im) => {
    const s = im.getAttribute('src');
    if (/^(data:|konoha:)/i.test(s)) return;
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(s)) { im.replaceWith(document.createTextNode('[外部画像: ' + s + ']')); return; }
    const rp = resolveRel(baseDir, s);
    if (rp === null) { im.replaceWith(document.createTextNode('[画像: ' + s + ']')); return; }
    im.setAttribute('src', viewerUrl(rp));
  });
  t.content.querySelectorAll('a[href]').forEach((l) => {
    const s = l.getAttribute('href');
    if (s.startsWith('#')) return;
    if (/^https?:/i.test(s)) { l.dataset.ext = s; }
    else if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) { const rp = resolveRel(baseDir, s.split('#')[0]); if (rp !== null) l.dataset.rel = rp; }
    l.setAttribute('href', '#');
  });
  return `<div class="md">${t.innerHTML}</div>`;
}
// リンクのクリック(アプリ内で .md/.html を開く / 外部は既定ブラウザ)
document.addEventListener('click', (ev) => {
  const l = ev.target.closest && ev.target.closest('.md a');
  if (!l) return;
  ev.preventDefault();
  if (l.dataset.ext) window.dev.openExternal(l.dataset.ext);
  else if (l.dataset.rel) openFile({ name: baseName(l.dataset.rel), path: l.dataset.rel });
});

// HTML を標準でビューア表示。タブでソース/README に切り替え可能。
async function showHtml({ title, htmlPath, dir, proj, readme, claude, aliasPath }) {
  state.sel = htmlPath;
  const src = (await window.dev.readText(htmlPath)) ?? '';
  const hdesc = aliasPath ? await window.dev.htmlDesc(aliasPath) : null; // HTML 自身の <meta description>(Konoha の説明とは別枠)
  const tabs = ['表示'].concat(readme ? ['README'] : []).concat(claude ? ['CLAUDE.md'] : []);
  $('#view').innerHTML = `<div class="bar2"><b id="ttl">${aliasPath ? dispHtml(aliasPath, title) : esc(title)}</b><span class="sp"></span>${KEBAB}</div>
    ${tabs.length > 1 ? `<div class="bar2">${tabs.map((t, n) => `<button class="tb${n ? '' : ' on'}" data-t="${t}">${t}</button>`).join('')}</div>` : ''}
    ${aliasPath ? descHtml(aliasPath) : ''}${hdesc ? `<div class="hdesc" title="index.html の meta description">${esc(hdesc)}</div>` : ''}<div id="pane"></div>`;
  if (aliasPath) bindDesc(aliasPath);
  const show = (t) => {
    document.querySelectorAll('.tb').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    setCur({ reveal: htmlPath, edit: htmlPath, htmlPath, htmlName: aliasPath ? disp(aliasPath, title) : title, watch: dir || dirOf(htmlPath), alias: aliasPath, desc: aliasPath, aliasName: title, tab: t, refresh: () => show('表示'), toggle: () => show(t === 'ソース' ? '表示' : 'ソース') });
    const pane = $('#pane');
    if (t === '表示') { const u = viewerUrl(htmlPath); fh.depth = 0; window.dev.frameReset(); pane.innerHTML = `<iframe id="fr" sandbox="${jsOn ? 'allow-scripts allow-popups' : ''}" src="${u}"></iframe>`; }
    else if (t === 'ソース') pane.innerHTML = `<pre>${esc(src)}</pre>`;
    else pane.innerHTML = `<div class="mdwrap">${renderMd(t === 'README' ? readme : claude, dir || dirOf(htmlPath))}</div>`;
  };
  document.querySelectorAll('.tb').forEach((b) => b.onclick = () => show(b.dataset.t));
  show('表示');
}

const openProject = (p) => { const pr = state.projects.find((x) => x.path === p); if (pr) record({ path: p, name: pr.name, dir: true }); const f = () => _openProject(p); f.key = 'p:' + p; go(f); };
async function _openProject(p) {
  const proj = state.projects.find((x) => x.path === p); if (!proj) return;
  const read = async (n) => await window.dev.readText(p + '/' + n);
  const readme = (await read('README.md')) ?? (await read('readme.md')) ?? (await read('README'));
  const claude = await read('CLAUDE.md');
  if (proj.hasIndexHtml) return showHtml({ title: proj.name, aliasPath: p, htmlPath: p + '/index.html', dir: p, proj, readme, claude });
  state.sel = p;
  $('#view').innerHTML = `<h2 style="font-size:20px;margin-top:0;display:flex;align-items:center"><span id="ttl">${dispHtml(p, proj.name)}</span><span class="sp"></span>${KEBAB}</h2>
    <p><span class="mut">更新 ${fmtDate(proj.updated)} ・ ${proj.fileCount}${proj.truncated?'+':''}ファイル ・ ${fmtSize(proj.size)}</span></p>
    ${descHtml(p)}
    ${readme ? `<h2>README</h2>${renderMd(readme, p)}` : '<p class="mut">README なし</p>'}
    ${claude ? `<h2>CLAUDE.md</h2>${renderMd(claude, p)}` : ''}`;
  bindDesc(p);
  setCur({ reveal: p, alias: p, desc: p, aliasName: proj.name });
}

async function showMd(e) {
  state.sel = e.path;
  const src = (await window.dev.readText(e.path)) ?? '';
  $('#view').innerHTML = `<div class="bar2"><b>${esc(e.name)}</b></div><div id="pane"></div>`;
  const show = (t) => {
    setCur({ reveal: e.path, edit: e.path, tab: t, toggle: () => show(t === 'ソース' ? '表示' : 'ソース') });
    $('#pane').innerHTML = t === '表示' ? `<div class="mdwrap">${renderMd(src, dirOf(e.path))}</div>` : `<pre>${esc(src)}</pre>`;
  };
  show('表示');
}

const openFile = (e) => { record({ path: e.path, name: e.name, dir: false }); const f = () => _openFile(e); f.key = 'f:' + e.path; go(f); };
// 画像のプレビュー(表示だけ。svg は <img> なのでスクリプトは動かない)。クリックで「画面に収める / 原寸」を切り替え。
const IMG_RE = /\.(png|jpe?g|gif|webp|svg|ico|avif|bmp)$/i;
async function showImage(e) {
  state.sel = e.path;
  $('#view').innerHTML = `<div class="bar2"><b>${esc(e.name)}</b><span class="sp"></span><span class="mut" id="imeta"></span></div>
    <div id="imgbox" class="fit"><img id="pimg" alt="${esc(e.name)}" title="クリックで原寸 / 画面に収める を切り替え"></div>`;
  const im = $('#pimg'); let size = null;
  const meta = () => { const m = $('#imeta'); if (m && state.sel === e.path) m.textContent = [im.naturalWidth ? `${im.naturalWidth} × ${im.naturalHeight} px` : '', size == null ? '' : fmtSize(size)].filter(Boolean).join(' ・ '); };
  im.onload = meta;
  im.onerror = () => { $('#imgbox').innerHTML = '<p class="mut">画像を表示できませんでした。右クリックの「' + FM + 'で表示」から開いてください。</p>'; };
  im.onclick = () => $('#imgbox').classList.toggle('fit');
  const load = () => { im.src = viewerUrl(e.path) + '?t=' + Date.now(); }; // 差し替えに追随できるよう毎回キャッシュを避ける
  const loadSize = async () => { const n = await window.dev.fileSize(e.path); if (state.sel === e.path) { size = n; meta(); } };
  load(); loadSize();
  // 先に表示してからサイズを埋める。別のファイルへ移った後に遅れて描き直さない(state.sel で判定)。
  setCur({ reveal: e.path, watch: dirOf(e.path), refresh: () => { load(); loadSize(); } });
}
async function _openFile(e) {
  if (IMG_RE.test(e.name)) return showImage(e);
  if (/\.(heic|heif)$/i.test(e.name)) {
    state.sel = e.path;
    $('#view').innerHTML = `<div class="bar2"><b>${esc(e.name)}</b></div><p class="mut">HEIC / HEIF はプレビューに対応していません。右クリックの「${FM}で表示」から開いてください。</p>`;
    setCur({ reveal: e.path }); return;
  }
  if (/\.(md|markdown)$/i.test(e.name)) return showMd(e);
  if (/\.html?$/i.test(e.name)) return showHtml({ title: e.name, htmlPath: e.path });
  state.sel = e.path;
  const t = await window.dev.readText(e.path);
  $('#view').innerHTML = `<h2 style="margin-top:0">${esc(e.name)}</h2><pre>${t === null ? '(読めないファイル)' : esc(t)}</pre>`;
  setCur({ reveal: e.path, edit: t === null ? null : e.path });
}

$('#q').oninput = renderTree;
document.querySelectorAll('#tabs button[data-v]').forEach((b) => b.onclick = () => setView(b.dataset.v));
// Claude Code などが編集したら、表示タブのプレビューを自動で読み直す
window.dev.onChanged(() => {
  const fr = $('#fr');
  if (cur.watch && cur.tab === '表示' && fr) window.dev.frameReload();
  else if ($('#pimg') && cur.refresh && !cur.tab) cur.refresh(); // 表示中の画像が差し替わったら読み直す
});
$('#back').onclick = goBack;
$('#rel').onclick = goReload;
window.dev.onCtx((id) => {
  if (id === 'back') goBack();
  else if (id === 'reload') goReload();
  else if (id === 'source' && cur.toggle) cur.toggle();
  else if (id === 'alias') aliasAction();
  else if (id === 'pin') pinAction();
  else if (id === 'claude' || id === 'codex') { const p = claudePath(); if (p) window.dev.openAgent(p, id); }
  else if (id === 'desc' && cur.desc) editDesc(cur.desc);
  else if (id === 'edit' && cur.edit) window.dev.editFile(cur.edit);
  else if (id === 'reveal' && cur.reveal) window.dev.reveal(cur.reveal);
});
// ---- サイドバー幅の調整(200px〜画面の半分 / ダブルクリックで初期値) ----
const clampSide = (w) => Math.round(Math.min(Math.max(200, window.innerWidth / 2), Math.max(200, w)));
const applySide = (w) => document.documentElement.style.setProperty('--side', clampSide(w) + 'px');
applySide(300);
(() => {
  const sp = $('#split');
  sp.onmousedown = (ev) => {
    ev.preventDefault(); document.body.classList.add('resizing');
    const mv = (e) => applySide(e.clientX);
    const up = (e) => {
      document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
      document.body.classList.remove('resizing'); state.ui.side = clampSide(e.clientX); saveUi();
    };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  };
  sp.ondblclick = () => { applySide(300); state.ui.side = 300; saveUi(); };
  window.addEventListener('resize', () => applySide(state.ui.side));
})();

// ---- ドキュメント内検索(⌘F) / PDF 出力(⌘P) ----
const fb = document.createElement('div'); fb.id = 'findbar'; fb.hidden = true;
fb.innerHTML = '<input id="fq" placeholder="ページ内検索"><span id="fc" class="mut"></span><button id="fp" title="前へ">↑</button><button id="fn" title="次へ">↓</button><button id="fx" title="閉じる">×</button>';
document.body.appendChild(fb);
const fq = fb.querySelector('#fq');
const findGo = (fwd, next) => window.dev.find(fq.value, fwd, next);
const findClose = () => { fb.hidden = true; window.dev.findStop(); $('#fc').textContent = ''; };
window.dev.onFindOpen(() => { fb.hidden = false; fq.focus(); fq.select(); if (fq.value) findGo(true, false); });
window.dev.onFindResult((r) => { $('#fc').textContent = fq.value ? `${r.i}/${r.n}` : ''; });
fq.oninput = () => findGo(true, false);
fq.onkeydown = (ev) => {
  if (ev.isComposing) return;
  if (ev.key === 'Enter') findGo(!ev.shiftKey, true); else if (ev.key === 'Escape') findClose();
};
$('#fp').onclick = () => findGo(false, true); $('#fn').onclick = () => findGo(true, true); $('#fx').onclick = findClose;
window.dev.onPrint(() => {
  if (cur.tab === '表示' && cur.htmlPath) window.dev.printPdf(viewerUrl(cur.htmlPath), cur.htmlName || 'document');
});
// ---- 内蔵ターミナル: 右下に場所だけ確保し、位置と大きさを main に知らせる ----
(async () => {
  const slot = $('#termslot'), btn = $('#termbtn');
  const report = () => { const r = slot.getBoundingClientRect(); window.dev.termBounds({ x: r.x, y: r.y, width: r.width, height: r.height }); };
  const applyTerm = (l) => {
    slot.hidden = !l.open; btn.classList.toggle('on', l.open);
    document.documentElement.style.setProperty('--termh', l.height + 'px'); report();
  };
  const l = await window.dev.termLayout(); if (!l) return; // macOS 以外はボタンも出さない
  btn.hidden = false; btn.onclick = () => window.dev.termToggle();
  window.dev.onTermLayout(applyTerm);
  window.dev.onTermRunning(setRunning);
  setRunning(await window.dev.termRunning()); // 画面を読み直しても、実行中の印を戻す
  new ResizeObserver(report).observe(slot);
  window.addEventListener('resize', report);
  applyTerm(l);
})();
nav.h = [homeEntry('dash')]; nav.i = 0;
load();
