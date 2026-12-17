const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;' }[c]));
const fmtSize = (n) => n > 1e9 ? (n/1e9).toFixed(1)+' GB' : n > 1e6 ? (n/1e6).toFixed(1)+' MB' : n > 1e3 ? (n/1e3).toFixed(0)+' KB' : n+' B';
const fmtDate = (t) => t ? new Date(t).toLocaleDateString('ja-JP') : '-';
const COLORS = { Node:'#68a063', Python:'#3776ab', Swift:'#f05138', Arduino:'#00979d', Web:'#e8a317', Notebook:'#f37726', Other:'#8e8e93' };
let state = { root:'', projects:[], view:'dash', sel:null, sort:'updated', aliases:{}, descs:{}, order:{ mode:'manual', orders:{} }, pins:[] };
// 表示名: 別名があればそれ、なければフォルダ名(実体)
const disp = (p, name) => state.aliases[p] || name;
const dispHtml = (p, name) => state.aliases[p] ? `${esc(state.aliases[p])} <span class="mut real">${esc(name)}</span>` : esc(name);

// ---- ブラウザ風ナビゲーション(戻る / 再読み込み) ----
const nav = { h: [], i: -1 };
let cur = { reveal: null, toggle: null, tab: null };
// 表示枠(iframe)の中の履歴の深さ(main がブラウザのセッション履歴から数えて通知)。深さ>0 なら、まず枠の中で戻る。
let fh = { depth: 0 };
const fhBack = () => fh.depth > 0 && cur.tab === '表示' && !!$('#fr');
window.dev.onFrameDepth((n) => { fh.depth = n; pushCtx(); });
window.dev.onOpenMd((p) => openFile({ name: p.split('/').pop(), path: p }));
let aliasTarget = null; // 右クリックしたツリー行(フォルダ)
function pushCtx() {
  window.dev.ctxState({ canBack: nav.i > 0 || fhBack(), source: cur.toggle ? (cur.tab === 'ソース' ? 'hide' : 'show') : null, reveal: !!cur.reveal, alias: !!(aliasTarget || cur.alias), desc: !!cur.desc && !aliasTarget, pin: pinState(), claude: !!claudePath() });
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
let watching = null;
function setCur(c) {
  const w = c.watch || null;
  if (w !== watching) { watching = w; window.dev.watch(w); }
  cur = c; aliasTarget = null; pushCtx(); }
// 右クリック直前に、別名の対象(ツリーのフォルダ行、無ければ表示中のプロジェクト)を決める
function markTarget(ev) {
  const row = ev.target.closest && ev.target.closest('#tree .node');
  aliasTarget = row && row.dataset.dir === '1' ? { row } : null;
  pushCtx();
}
document.addEventListener('mousedown', (ev) => { if (ev.button === 2 || ev.ctrlKey) markTarget(ev); }, true);
document.addEventListener('contextmenu', markTarget, true);
window.addEventListener('blur', () => { aliasTarget = null; pushCtx(); }); // HTML表示枠へフォーカスが移ったら解除
function aliasAction() {
  if (aliasTarget && aliasTarget.row) { aliasTarget.row.ondblclick({ stopPropagation() {} }); return; }
  const p = cur.alias, name = cur.aliasName;
  if (p && $('#ttl')) editAlias($('#ttl'), p, name, () => { renderTree(); _openProject(p); });
}
function go(fn) {
  const last = nav.h[nav.i];
  if (fn.key && last && last.key === fn.key) { setCur({}); fn(); return; }
  nav.h = nav.h.slice(0, nav.i + 1); nav.h.push(fn); nav.i++; setCur({}); fn(); }
function goBack() {
  if (fhBack()) { window.dev.frameBack(); return; }  // 枠の中のページ履歴が先
  if (nav.i > 0) { nav.i--; setCur({}); nav.h[nav.i](); } }
// 再読み込み = ~/Dev を再スキャンし(新規 index.html / favicon / フォルダの増減を反映)、表示中の画面を描き直す
async function goReload() {
  const fn = nav.h[nav.i]; if (!fn) return;
  const btn = $('#rel'); if (btn.disabled) return;
  btn.disabled = true; btn.classList.add('spin');
  try {
    const r = await window.dev.scan();
    state.root = r.root; state.projects = r.projects;
    for (const k of Object.keys(favCache)) delete favCache[k];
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
  const pen = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  return `<div class="desc" id="desc"><div class="descbody">${d ? esc(d) : '<span class="mut">説明なし ― 右クリックで追加</span>'}</div><button id="de" class="pen" title="説明を編集">${pen}</button></div>`;
}
// 編集に入る: アイコン or 右クリック「説明を編集…」。外側クリックでは保存も破棄もしない(書きかけを失わない)。
function editDesc(p) {
  const box = $('#desc'); if (!box) return;
  if ($('#dta')) { $('#dta').focus(); return; }
  box.innerHTML = `<div style="flex:1"><textarea id="dta" rows="4" placeholder="このフォルダの説明(Cmd+Enterで保存 / Escで取消)"></textarea><div class="mt"><button id="dsv">保存</button> <button id="dcn">取消</button></div></div>`;
  const ta = $('#dta'); ta.value = state.descs[p] || ''; ta.focus();
  const done = () => { box.outerHTML = descHtml(p); bindDesc(p); };
  const save = async () => { state.descs = await window.dev.setDesc(p, ta.value); done(); };
  $('#dsv').onclick = save; $('#dcn').onclick = done;
  ta.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && ev.metaKey) save(); else if (ev.key === 'Escape') done(); };
}
function bindDesc(p) { const b = $('#de'); if (b) b.onclick = () => editDesc(p); }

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
  const r = await window.dev.scan();
  state.root = r.root; state.projects = r.projects;
  renderTree(); render(); loadFavicons();
}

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
  const match = (p) => !q || p.name.toLowerCase().includes(q) || disp(p.path, '').toLowerCase().includes(q) || (state.descs[p.path] || '').toLowerCase().includes(q);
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
  // 下部: 全フォルダ(A-Z 固定)
  box.appendChild(head('すべて (A-Z)'));
  state.projects.filter(match).sort((a, b) => a.name.localeCompare(b.name))
    .forEach((p) => box.appendChild(makeNode({ name:p.name, path:p.path, dir:true, top:p }, true, 'all')));
}

// フォルダ印: 青=Konoha対応(index.html あり) / 灰=非対応 / 黄の点=README あり。
// favicon があれば、名前の後ろに小さく添える。
const favCache = {};
const FOLDER_SVG = '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor"/></svg>';
function folderIcon(p) {
  const tip = (p.hasIndexHtml ? 'Konoha対応(index.html あり)' : '非対応') + (p.hasReadme ? ' / README あり' : '');
  return `<span class="fold ${p.hasIndexHtml ? 'blue' : 'gray'}${p.hasReadme ? ' rd' : ''}" title="${tip}">${FOLDER_SVG}</span>`;
}
function htmlMark(p) {
  const f = p.hasIndexHtml && favCache[p.path];
  return f ? `<img class="fav" src="${f}">` : '';
}
async function loadFavicons() {
  await Promise.all(state.projects.filter((p) => p.hasIndexHtml && !(p.path in favCache)).map(async (p) => {
    favCache[p.path] = await window.dev.favicon(p.path);
  }));
  renderTree(); render();
}

function makeNode(e, top, sect) {
  const wrap = document.createElement('div');
  const row = document.createElement('div');
  row.className = 'node'; row.dataset.dir = e.dir ? '1' : '0'; row.dataset.path = e.path; row.dataset.top = top ? '1' : '0'; row.dataset.sect = sect || '';
  const icon = () => (e.top ? folderIcon(e.top) : e.dir ? folderIcon({}) : '');
  const mark = () => (e.top ? htmlMark(e.top) : '');
  // ▸/▾ だけが展開トグル。タイトルのクリックは「開く」だけ。
  const label = (open) => `<span class="arw">${e.dir ? (open ? '▾' : '▸') : '·'}</span>${icon()}<span class="lbl">${dispHtml(e.path, e.name)} ${mark()}</span>`;
  row.innerHTML = label(false); row.title = e.dir ? e.path + '(ダブルクリックで別名 / ドラッグで並べ替え)' + (state.descs[e.path] ? '\n' + state.descs[e.path] : '') : e.path;
  row.ondblclick = (ev) => { if (!e.dir) return; ev.stopPropagation(); editAlias(row, e.path, e.name, () => { row.innerHTML = label(open); if (top) { renderTree(); render(); } }); };
  let kids = null, open = false;
  row.onclick = async (ev) => {
    ev.stopPropagation();
    document.querySelectorAll('.node.sel').forEach((n) => n.classList.remove('sel'));
    row.classList.add('sel');
    if (e.dir && ev.target.closest('.arw')) {
      if (!kids) {
        kids = document.createElement('div'); kids.className = 'kids'; wrap.appendChild(kids);
        sortSiblings(e.path, await window.dev.listDir(e.path)).forEach((c) => kids.appendChild(makeNode(c, false)));
      }
      open = !open; kids.hidden = !open;
      row.innerHTML = label(open);
    } else if (e.dir) { if (top) openProject(e.path); }
    else openFile(e);
  };
  wrap.appendChild(row);
  setupDnD(row, wrap);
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
  $('#view').innerHTML = v === 'dash' ? dashboard() : v === 'map' ? treemap() : timeline();
  bindRows();
}

function bindRows() {
  document.querySelectorAll('[data-p]').forEach((el) => el.onclick = () => openProject(el.dataset.p));
  document.querySelectorAll('th[data-s]').forEach((el) => el.onclick = () => { state.sort = el.dataset.s; render(); });
}

function dashboard() {
  const P = state.projects;
  const kinds = {}; P.forEach((p) => p.kinds.forEach((k) => kinds[k] = (kinds[k] || 0) + 1));
  const withReadme = P.filter((p) => p.hasReadme).length, withClaude = P.filter((p) => p.hasClaudeMd).length;
  const total = P.reduce((a, p) => a + p.size, 0);
  const maxK = Math.max(1, ...Object.values(kinds));
  const sorted = [...P].sort((a, b) => state.sort === 'name' ? a.name.localeCompare(b.name) : state.sort === 'size' ? b.size - a.size : b.updated - a.updated);
  return `<div class="cards">
    <div class="card"><b>${P.length}</b><span>プロジェクト</span></div>
    <div class="card"><b>${withReadme}</b><span>README あり</span></div>
    <div class="card"><b>${withClaude}</b><span>CLAUDE.md あり</span></div>
    <div class="card"><b>${fmtSize(total)}</b><span>走査対象の合計</span></div></div>
    <h2>種別</h2>${Object.entries(kinds).sort((a,b)=>b[1]-a[1]).map(([k,n]) =>
      `<div style="display:flex;gap:8px;align-items:center;margin:3px 0"><span style="width:70px">${k}</span><div class="bar" style="width:${n/maxK*60}%;background:${COLORS[k]}"></div><span class="mut">${n}</span></div>`).join('')}
    <h2>プロジェクト一覧</h2><table><tr><th data-s="name">名前</th><th>説明</th><th>種別</th><th data-s="updated">更新</th><th data-s="size">サイズ</th><th>ファイル</th></tr>
    ${sorted.map((p) => `<tr class="row" data-p="${esc(p.path)}"><td>${folderIcon(p)}${dispHtml(p.path, p.name)} ${htmlMark(p)}</td><td class="dcol">${esc((state.descs[p.path] || '').split('\n')[0].slice(0, 60))}</td><td>${p.kinds.map((k)=>`<span class="tag">${k}</span>`).join('')}</td><td>${fmtDate(p.updated)}</td><td>${fmtSize(p.size)}</td><td>${p.fileCount}${p.truncated?'+':''}</td></tr>`).join('')}</table>
    <p class="mut">フォルダ: 青=Konoha対応(index.html あり) / 灰=非対応 / 黄の点=README あり。除外: node_modules / .git / venv / 大型ツール等。1プロジェクト ${2000} ファイルで打ち切り(+表示)。</p>`;
}

// squarified ではなく簡易 slice-and-dice。ファイル数で面積を決める。
function treemap() {
  const W = 900, H = 560;
  const items = state.projects.map((p) => ({ p, v: Math.max(1, p.fileCount) })).sort((a, b) => b.v - a.v);
  const out = []; let x = 0, y = 0, w = W, h = H, rest = items.reduce((a, i) => a + i.v, 0), horiz = true, row = [];
  const flush = () => {
    const sum = row.reduce((a, i) => a + i.v, 0);
    if (horiz) { const rh = h * sum / rest; let cx = x; row.forEach((i) => { const cw = w * i.v / sum; out.push([i, cx, y, cw, rh]); cx += cw; }); y += rh; h -= rh; }
    else { const rw = w * sum / rest; let cy = y; row.forEach((i) => { const ch = h * i.v / sum; out.push([i, x, cy, rw, ch]); cy += ch; }); x += rw; w -= rw; }
    rest -= sum; row = []; horiz = w >= h;
  };
  const worst = (r) => { const s = r.reduce((a, i) => a + i.v, 0), side = Math.min(w, h), len = side * side * s / rest;
    return Math.max(...r.map((i) => Math.max(len * i.v / (s * s) * 1 , s * s / (len * i.v)))); };
  horiz = w >= h;
  items.forEach((i) => { if (row.length && worst([...row, i]) > worst(row)) flush(); row.push(i); });
  if (row.length) flush();
  return `<h2>ファイル数でのツリーマップ(クリックで詳細)</h2><svg width="100%" viewBox="0 0 ${W} ${H}">${out.map(([i, rx, ry, rw, rh]) =>
    `<g class="tm" data-p="${esc(i.p.path)}"><rect x="${rx}" y="${ry}" width="${rw}" height="${rh}" fill="${COLORS[i.p.kinds[0]]}" stroke="#fff"/>${rw > 60 && rh > 16 ? `<text x="${rx+4}" y="${ry+13}" style="fill:#fff">${esc(disp(i.p.path, i.p.name).slice(0, Math.floor(rw/6.5)))}</text>` : ''}<title>${esc(disp(i.p.path, i.p.name))} (${esc(i.p.name)}) ${i.p.fileCount}ファイル</title></g>`).join('')}</svg>`;
}

function timeline() {
  const P = [...state.projects].filter((p) => p.updated).sort((a, b) => b.updated - a.updated);
  const byMonth = {};
  P.forEach((p) => { const d = new Date(p.updated), k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; (byMonth[k] ||= []).push(p); });
  return `<h2>最終更新の月別</h2>` + Object.entries(byMonth).sort((a,b)=>b[0].localeCompare(a[0])).map(([m, ps]) =>
    `<h2>${m} <span class="mut">(${ps.length})</span></h2>${ps.map((p)=>`<span class="tag" data-p="${esc(p.path)}" title="${esc(p.name)}" style="cursor:pointer;border-color:${COLORS[p.kinds[0]]}">${esc(disp(p.path, p.name))}</span>`).join('')}`).join('');
}

// ~/Dev/<プロジェクト>/… を konoha://<プロジェクトのホスト>/… に変換(そのプロジェクトの外は読めない)
const viewerUrl = (p) => {
  if (!p.startsWith(state.root + '/')) return 'konoha://invalid/';
  const parts = p.slice(state.root.length + 1).split('/');
  if (parts.length === 1) return 'konoha://root/' + encodeURIComponent(parts[0]); // ~/Dev 直下のファイル
  return 'konoha://' + hostFor(parts[0]) + '/' + parts.slice(1).map(encodeURIComponent).join('/');
};
let jsOn = true;

// ---- Markdown ビューア(marked で変換 → DOMPurify で無害化 → 相対パスを書き換え) ----
const dirOf = (p) => p.slice(0, p.lastIndexOf('/'));
const safeDec = (s) => { try { return decodeURIComponent(s); } catch { return s; } }; // 裸の % などで例外にしない
const resolveRel = (dir, rel) => {
  try { return safeDec(new URL(rel, 'konoha://local' + dir.split('/').map(encodeURIComponent).join('/') + '/').pathname); }
  catch { return null; }
};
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
  else if (l.dataset.rel) openFile({ name: l.dataset.rel.split('/').pop(), path: l.dataset.rel });
});

// HTML を標準でビューア表示。タブでソース/README に切り替え可能。
async function showHtml({ title, htmlPath, dir, proj, readme, claude, aliasPath }) {
  state.sel = htmlPath;
  const src = (await window.dev.readText(htmlPath)) ?? '';
  const tabs = ['表示'].concat(readme ? ['README'] : []).concat(claude ? ['CLAUDE.md'] : []);
  $('#view').innerHTML = `<div class="bar2"><b id="ttl">${aliasPath ? dispHtml(aliasPath, title) : esc(title)}</b> ${proj ? proj.kinds.map((k)=>`<span class="tag">${k}</span>`).join('') : ''}
    <span class="sp"></span><button id="js">JS: ${jsOn ? 'ON' : 'OFF'}</button></div>
    ${tabs.length > 1 ? `<div class="bar2">${tabs.map((t, n) => `<button class="tb${n ? '' : ' on'}" data-t="${t}">${t}</button>`).join('')}</div>` : ''}
    ${aliasPath ? descHtml(aliasPath) : ''}<div id="pane"></div>`;
  if (aliasPath) bindDesc(aliasPath);
  const show = (t) => {
    document.querySelectorAll('.tb').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    setCur({ reveal: htmlPath, watch: dir || dirOf(htmlPath), alias: aliasPath, desc: aliasPath, aliasName: title, tab: t, toggle: () => show(t === 'ソース' ? '表示' : 'ソース') });
    const pane = $('#pane');
    if (t === '表示') { const u = viewerUrl(htmlPath); fh.depth = 0; window.dev.frameReset(); pane.innerHTML = `<iframe id="fr" sandbox="${jsOn ? 'allow-scripts' : ''}" src="${u}"></iframe>`; }
    else if (t === 'ソース') pane.innerHTML = `<pre>${esc(src)}</pre>`;
    else pane.innerHTML = `<div class="mdwrap">${renderMd(t === 'README' ? readme : claude, dir || dirOf(htmlPath))}</div>`;
  };
  document.querySelectorAll('.tb').forEach((b) => b.onclick = () => show(b.dataset.t));
  $('#js').onclick = () => { jsOn = !jsOn; $('#js').textContent = 'JS: ' + (jsOn ? 'ON' : 'OFF'); show('表示'); };
  show('表示');
}

const openProject = (p) => { const f = () => _openProject(p); f.key = 'p:' + p; go(f); };
async function _openProject(p) {
  const proj = state.projects.find((x) => x.path === p); if (!proj) return;
  const read = async (n) => await window.dev.readText(p + '/' + n);
  const readme = (await read('README.md')) ?? (await read('readme.md')) ?? (await read('README'));
  const claude = await read('CLAUDE.md');
  if (proj.hasIndexHtml) return showHtml({ title: proj.name, aliasPath: p, htmlPath: p + '/index.html', dir: p, proj, readme, claude });
  state.sel = p;
  $('#view').innerHTML = `<h2 style="font-size:20px;margin-top:0"><span id="ttl">${dispHtml(p, proj.name)}</span></h2>
    <p>${proj.kinds.map((k)=>`<span class="tag">${k}</span>`).join('')} <span class="mut">更新 ${fmtDate(proj.updated)} ・ ${proj.fileCount}${proj.truncated?'+':''}ファイル ・ ${fmtSize(proj.size)}</span></p>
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
    setCur({ reveal: e.path, tab: t, toggle: () => show(t === 'ソース' ? '表示' : 'ソース') });
    $('#pane').innerHTML = t === '表示' ? `<div class="mdwrap">${renderMd(src, dirOf(e.path))}</div>` : `<pre>${esc(src)}</pre>`;
  };
  show('表示');
}

const openFile = (e) => { const f = () => _openFile(e); f.key = 'f:' + e.path; go(f); };
async function _openFile(e) {
  if (/\.(md|markdown)$/i.test(e.name)) return showMd(e);
  if (/\.html?$/i.test(e.name)) return showHtml({ title: e.name, htmlPath: e.path });
  state.sel = e.path;
  const t = await window.dev.readText(e.path);
  $('#view').innerHTML = `<h2 style="margin-top:0">${esc(e.name)}</h2><pre>${t === null ? '(読めないファイル)' : esc(t)}</pre>`;
  setCur({ reveal: e.path });
}

$('#q').oninput = renderTree;
document.querySelectorAll('#tabs button[data-v]').forEach((b) => b.onclick = () => setView(b.dataset.v));
// Claude Code などが編集したら、表示タブのプレビューを自動で読み直す
window.dev.onChanged(() => {
  const fr = $('#fr');
  if (cur.watch && cur.tab === '表示' && fr) window.dev.frameReload();
});
$('#back').onclick = goBack;
$('#rel').onclick = goReload;
window.dev.onCtx((id) => {
  if (id === 'back') goBack();
  else if (id === 'reload') goReload();
  else if (id === 'source' && cur.toggle) cur.toggle();
  else if (id === 'alias') aliasAction();
  else if (id === 'pin') pinAction();
  else if (id === 'claude') { const p = claudePath(); if (p) window.dev.openClaude(p); }
  else if (id === 'desc' && cur.desc) editDesc(cur.desc);
  else if (id === 'reveal' && cur.reveal) window.dev.reveal(cur.reveal);
});
nav.h = [homeEntry('dash')]; nav.i = 0;
load();
