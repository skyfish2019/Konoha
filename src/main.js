const { app, BrowserWindow, ipcMain, shell, protocol, net, Menu, dialog, session, webFrameMain } = require('electron');
const { pathToFileURL } = require('url');
const { execFile, spawn } = require('child_process');
const { TOOLS, enabledTools, terminalArgs, winLaunch } = require('./terminal');
const { winEditor, isExe, openDetached } = require('./editor');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { scanRoot, listDir } = require('./scanner');
const { faviconFor } = require('./favicon');
const { hostFor } = require('./viewhost');
const { isNoise, isMod } = require('./platform');
const { titleFor, descFor } = require('./title');
const { searchRoot } = require('./search');
const { initRoot } = require('./seed');
const { createTermHost } = require('./termhost');

// 読み込むフォルダ。標準は ~/Konoha。変更は「ファイル → フォルダを選ぶ…」(設定は userData/settings.json に保存)。
const DEFAULT_ROOT = path.join(os.homedir(), 'Konoha');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
function loadRoot() {
  try {
    const r = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).root;
    if (typeof r === 'string' && path.isAbsolute(r) && fs.statSync(r).isDirectory()) return path.resolve(r);
  } catch {}
  return DEFAULT_ROOT;
}
function saveSettings(patch) { // 他の設定は残して、指定した項目だけ更新(undefined は削除)
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  let cur = {}; try { cur = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {}; } catch {}
  const next = { ...cur, ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2));
}
const saveRoot = (r) => saveSettings({ root: r });
// Claude Code / Codex を使うかどうか(Konoha メニューで切り替える。使わないものは右クリックに出さない)
const AGENT_NAMES = { claude: 'Claude Code', codex: 'Codex' };
function loadAgents() {
  let a; try { a = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).agents; } catch {}
  return Object.fromEntries(TOOLS.map((t) => [t, enabledTools(a).includes(t)]));
}
let agents = loadAgents();
function setAgent(tool, on) { agents = { ...agents, [tool]: !!on }; saveSettings({ agents }); buildMenu(); termHost?.refresh(); }
const ROOT = loadRoot();
// 標準フォルダは無ければ作り、そのときだけサンプル(Konoha喫茶)を入れる
if (ROOT === DEFAULT_ROOT) { try { initRoot(ROOT, path.join(__dirname, '..', 'samples')); } catch (err) { console.error('initRoot failed:', err.message); } }
const MAX_READ = 512 * 1024;
const IS_WIN = process.platform === 'win32';
const REVEAL = IS_WIN ? 'エクスプローラーで表示' : 'Finderで表示';

// ROOT配下のパスだけ許可(パストラバーサル対策)
function inRoot(p) {
  const r = path.resolve(String(p));
  return r === ROOT || r.startsWith(ROOT + path.sep);
}

// 読み取り系は、シンボリックリンクを解決した実体のパスで判定する(~/.ssh などへのリンクで外に出さない)
let ROOT_REAL = ROOT;
try { ROOT_REAL = fs.realpathSync(ROOT); } catch {}
function realInRoot(p) {
  try {
    const r = fs.realpathSync(String(p));
    return r === ROOT_REAL || r.startsWith(ROOT_REAL + path.sep);
  } catch { return false; }
}

// konoha://<プロジェクトのホスト>/<プロジェクト内パス> 。ホストが読み込みフォルダ直下の1フォルダに対応し、そこより外は配信しない。
// (host === 'root' は読み込みフォルダ直下のファイル(ルートの .md の画像など)専用で、サブフォルダは配信しない)
protocol.registerSchemesAsPrivileged([{ scheme: 'konoha', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

let hostCache = { at: 0, map: new Map() };
function rootForHost(host) {
  if (host === 'root') return ROOT_REAL;
  if (Date.now() - hostCache.at > 5000 || !hostCache.map.has(host)) {
    const map = new Map();
    try { for (const e of fs.readdirSync(ROOT_REAL, { withFileTypes: true })) if (e.isDirectory() || e.isSymbolicLink()) map.set(hostFor(e.name), path.join(ROOT_REAL, e.name)); } catch {}
    hostCache = { at: Date.now(), map };
  }
  const d = hostCache.map.get(host);
  if (!d) return null;
  try { const r = fs.realpathSync(d); return realInRoot(r) && fs.statSync(r).isDirectory() ? r : null; } catch { return null; }
}

// konoha:// URL → 実ファイルのパス(Markdown へのリンクを Konoha の Markdown ビューアで開くために使う)
function pathFromViewUrl(url) {
  try {
    const u = new URL(url); const root = rootForHost(u.hostname); if (!root) return null;
    const p = fs.realpathSync(path.join(root, decodeURIComponent(u.pathname)));
    return (p === root || p.startsWith(root + path.sep)) ? p : null;
  } catch { return null; }
}

async function serveLocal(req) {
  const deny = (s, t) => new Response(t, { status: s });
  try {
    const u = new URL(req.url);
    const rootDir = rootForHost(u.hostname);
    if (!rootDir) return deny(404, 'not found');
    const within = (x) => x === rootDir || x.startsWith(rootDir + path.sep);
    let p = fs.realpathSync(path.join(rootDir, decodeURIComponent(u.pathname))); // 不正な % は例外 → 404 / '..' は within で拒否
    if (!within(p)) return deny(403, 'forbidden'); // プロジェクトの外(シンボリックリンク経由を含む)は読ませない
    if (fs.statSync(p).isDirectory()) { p = fs.realpathSync(path.join(p, 'index.html')); if (!within(p)) return deny(403, 'forbidden'); }
    const rel = path.relative(rootDir, p).split(path.sep);
    if (rel.some((s) => s.startsWith('.'))) return deny(403, 'forbidden'); // .env / .git / .ssh など
    if (u.hostname === 'root' && rel.length !== 1) return deny(403, 'forbidden');
    const range = req.headers.get('range');
    const r = await net.fetch(pathToFileURL(p).toString(), range ? { headers: { Range: range } } : undefined);
    const h = new Headers(r.headers);
    h.set('Cache-Control', 'no-store');
    // 表示枠のページの fetch/XHR/WebSocket は「自分のプロジェクトのホスト」だけ許可(他プロジェクト・外部への通信を遮断)
    h.set('Content-Security-Policy', `connect-src konoha://${u.hostname}`);
    return new Response(r.body, { status: r.status, headers: h });
  } catch { return deny(404, 'not found'); }
}

// 別名はアプリ自身の設定ファイル(userData)にだけ保存する。読み込みフォルダ側には書き込まない。
const ALIAS_FILE = () => path.join(app.getPath('userData'), 'aliases.json');
let aliases = {};
function loadAliases() { try { aliases = JSON.parse(fs.readFileSync(ALIAS_FILE(), 'utf8')) || {}; } catch { aliases = {}; } }
function saveAliases() {
  const f = ALIAS_FILE(), tmp = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(aliases, null, 2)); fs.renameSync(tmp, f);
}
// 最上位階層(読み込みフォルダ直下)のフォルダ説明。これもアプリ自身の設定にだけ保存する。
const DESC_FILE = () => path.join(app.getPath('userData'), 'descriptions.json');
let descs = {};
function loadDescs() { try { descs = JSON.parse(fs.readFileSync(DESC_FILE(), 'utf8')) || {}; } catch { descs = {}; } }
ipcMain.handle('descs', () => descs);
ipcMain.handle('setDesc', (_e, p, text) => {
  const r = path.resolve(String(p));
  if (path.dirname(r) !== ROOT) return descs; // 最上位のみ
  const t = String(text ?? '').trim().slice(0, 2000);
  if (t) descs[r] = t; else delete descs[r];
  const f = DESC_FILE(), tmp = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(descs, null, 2)); fs.renameSync(tmp, f);
  return descs;
});
// 右クリックと「⋮」ボタンで共通の、表示中のものに対するメニュー
function viewMenu(selectionText) {
  const send = (id) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('ctx-action', id); };
    const s = ctxSpec, t = [];
    if (selectionText) t.push({ role: 'copy', label: 'コピー' }, { type: 'separator' });
    t.push({ label: '戻る', enabled: !!s.canBack, click: () => send('back') });
    t.push({ label: '再読み込み', click: () => send('reload') });
    t.push({ type: 'separator' });
    // 管理(名前・説明・固定)
    const mg = [];
    if (s.alias) mg.push({ label: '別名を付ける・変更…', click: () => send('alias') });
    if (s.desc) mg.push({ label: '説明を編集…', click: () => send('desc') });
    if (s.pin) mg.push({ label: s.pin === 'pin' ? '上部に固定' : '固定を解除', click: () => send('pin') });
    if (mg.length) t.push(...mg, { type: 'separator' });
    // 外へ渡す
    if (s.edit) t.push({ label: 'エディタで開く', click: () => send('edit') });
    t.push({ label: REVEAL, enabled: !!s.reveal, click: () => send('reveal') });
    if (s.claude) t.push(...enabledTools(agents).map((id) => ({ label: `${AGENT_NAMES[id]} で開く…`, click: () => send(id) })));
    // 表示の詳細設定(末尾)
    if (s.source || s.js) t.push({ type: 'separator' });
    if (s.source) t.push({ label: s.source === 'show' ? 'ソースを表示' : 'ソースを閉じる(表示に戻る)', click: () => send('source') });
    if (s.js) t.push({ label: 'ページの JavaScript を実行する', type: 'checkbox', checked: jsOn, click: () => setJs(!jsOn) });
  return t;
}
ipcMain.on('popup-menu', (e, x, y) => {
  const w = BrowserWindow.fromWebContents(e.sender); if (!w) return;
  Menu.buildFromTemplate(viewMenu('')).popup({ window: w, x: Math.round(x), y: Math.round(y) });
});
// 右クリックメニュー: レンダラから現在の状態を受け取り、ネイティブメニューを出す
let jsOn = true; // 表示枠の JavaScript 実行可否(既定 ON。再起動で ON に戻る)
const setJs = (v) => { jsOn = v; if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('js-set', v); buildMenu(); };
let ctxSpec = { canBack: false, source: null, reveal: false, alias: false, desc: false, pin: null, claude: false, edit: false };
ipcMain.on('ctx-state', (_e, s) => { ctxSpec = s || ctxSpec; });

// 並び順(任意入れ替え)。mode: 'manual'(既定) | 'name'(A-Z)。親フォルダごとに子の並びを保存する。
const ORDER_FILE = () => path.join(app.getPath('userData'), 'order.json');
let order = { mode: 'manual', orders: {} };
function loadOrder() {
  try { const o = JSON.parse(fs.readFileSync(ORDER_FILE(), 'utf8')); order = { mode: o.mode === 'name' ? 'name' : 'manual', orders: o.orders || {} }; }
  catch { order = { mode: 'manual', orders: {} }; }
}
ipcMain.handle('order', () => order);
ipcMain.handle('setOrder', (_e, parent, list) => {
  const par = path.resolve(String(parent));
  if (!inRoot(par) || !Array.isArray(list) || list.length > 5000) return order;
  const ok = list.map((p) => path.resolve(String(p))).filter((p) => path.dirname(p) === par); // 直下の子だけ
  order.orders[par] = ok;
  const f = ORDER_FILE(), tmp = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(order, null, 2)); fs.renameSync(tmp, f);
  return order;
});
// 固定フォルダ(サイドバー上部)。読み込みフォルダ直下のフォルダだけ。順序つき。
const PIN_FILE = () => path.join(app.getPath('userData'), 'pins.json');
let pins = [];
function loadPins() { try { const a = JSON.parse(fs.readFileSync(PIN_FILE(), 'utf8')); pins = Array.isArray(a) ? a : []; } catch { pins = []; } }
ipcMain.handle('pins', () => pins);
ipcMain.handle('setPins', (_e, list) => {
  if (!Array.isArray(list) || list.length > 500) return pins;
  pins = [...new Set(list.map((p) => path.resolve(String(p))).filter((p) => path.dirname(p) === ROOT))];
  const f = PIN_FILE(), tmp = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(pins, null, 2)); fs.renameSync(tmp, f);
  return pins;
});
// 画面状態(最近開いた項目・最後に開いた項目・ツリーの展開状態)。アプリ自身の設定にだけ保存する。
const UI_FILE = () => path.join(app.getPath('userData'), 'ui.json');
const strs = (a, n) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x.length < 1000).slice(0, n) : []);
const item = (o) => (o && typeof o.path === 'string' && typeof o.name === 'string' && o.path.length < 1000 ? { path: o.path, name: o.name.slice(0, 300), dir: !!o.dir } : null);
let ui = { recents: [], last: null, expanded: [], recentClosed: false, side: 300, sort: 'updated', sortDir: 'desc' };
function cleanUi(o) {
  o = o || {};
  return { recents: (Array.isArray(o.recents) ? o.recents : []).map(item).filter(Boolean).slice(0, 20), last: item(o.last), expanded: strs(o.expanded, 2000), recentClosed: !!o.recentClosed, side: Number.isFinite(o.side) ? Math.min(2000, Math.max(0, o.side)) : 300,
    sort: ['name', 'started', 'updated', 'size', 'files'].includes(o.sort) ? o.sort : 'updated', sortDir: o.sortDir === 'asc' ? 'asc' : 'desc' };
}
function loadUi() { try { ui = cleanUi(JSON.parse(fs.readFileSync(UI_FILE(), 'utf8'))); } catch { ui = cleanUi(); } }
ipcMain.handle('ui', () => ui);
ipcMain.handle('setUi', (_e, u) => {
  ui = cleanUi(u);
  const f = UI_FILE(), tmp = f + '.tmp';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(ui)); fs.renameSync(tmp, f);
  return ui;
});
// 画像の配信(serveLocal)と同じく、.で始まる名前を含むパスのサイズは返さない
ipcMain.handle('fileSize', (_e, p) => {
  try {
    if (!realInRoot(p)) return null;
    const real = fs.realpathSync(p);
    if (path.relative(ROOT_REAL, real).split(path.sep).some((x) => x.startsWith('.'))) return null;
    return fs.statSync(real).size;
  } catch { return null; }
});
// 全文検索: 読み込みフォルダ配下の md / txt / html。読み取りだけ。同時に走るのは1件(新しい検索が来たら古い結果は破棄される)
ipcMain.handle('search', (_e, q) => searchRoot(ROOT, String(q ?? '').slice(0, 200)));
ipcMain.handle('htmlDesc', (_e, p) => (realInRoot(p) ? descFor(fs.realpathSync(p)) : null));
ipcMain.handle('title', (_e, p) => (realInRoot(p) ? titleFor(fs.realpathSync(p)) : null));

// 表示中のドキュメント内検索(⌘F)
ipcMain.on('find', (e, text, forward, next) => {
  const wc = e.sender; text = String(text || '');
  if (!text) { wc.stopFindInPage('clearSelection'); return; }
  wc.findInPage(text, { forward: forward !== false, findNext: !!next });
});
ipcMain.on('find-stop', (e) => e.sender.stopFindInPage('clearSelection'));

// PDF 出力(⌘P): 表示中の HTML を JS 無効の隠しウィンドウで読み直し、保存先を選んで PDF にする。
ipcMain.handle('printPdf', async (_e, url, name) => {
  if (!pathFromViewUrl(String(url))) return false;
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  try {
    await w.loadURL(String(url));
    const pdf = await w.webContents.printToPDF({ printBackground: true });
    const base = String(name || 'document').replace(/[\\/:*?"<>|]/g, '_').replace(/\.html?$/i, '').slice(0, 80) || 'document';
    const r = await dialog.showSaveDialog(mainWin, { defaultPath: path.join(app.getPath('downloads'), base + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return false;
    fs.writeFileSync(r.filePath, pdf); return true;
  } catch { return false; } finally { w.destroy(); }
});

// 外部のターミナルで Claude Code / Codex を起動(ユーザーが右クリックで明示したときだけ)。
// Konoha 自身は編集しない。対象は読み込みフォルダ配下のフォルダ(実体のパスで判定)に限る。
ipcMain.handle('openAgent', (_e, dir, tool) => {
  try {
    if (!enabledTools(agents).includes(tool)) return false;
    const real = fs.realpathSync(String(dir));
    if (real === ROOT_REAL || !realInRoot(real) || !fs.statSync(real).isDirectory()) return false;
    const done = (err) => { if (err) console.error('openAgent failed:', err.message); };
    if (IS_WIN) { const w = winLaunch(real, tool); execFile(w.file, w.args, w.options, done); }
    else execFile('osascript', terminalArgs(real, tool), done);
    return true;
  } catch (err) {
    console.error('openAgent failed:', err.message);
    if (IS_WIN && String(dir).startsWith('\\\\')) dialog.showMessageBox(mainWin, { type: 'warning', buttons: ['OK'], message: '起動できませんでした', detail: 'ネットワーク上のフォルダ(\\\\server\\share)では起動できません。' });
    return false;
  }
});

// 表示中プロジェクトの変更を監視(読み取りのみ)。変わったらレンダラへ通知して自動リロード。
let watcher = null, watchTimer = null;
ipcMain.on('watch', (e, dir) => {
  if (watcher) { watcher.close(); watcher = null; }
  if (!dir) return;
  try {
    const real = fs.realpathSync(String(dir));
    if (real === ROOT_REAL || !realInRoot(real)) return;
    watcher = fs.watch(real, { recursive: true }, (_ev, f) => {
      if (f && isNoise(f)) return;
      clearTimeout(watchTimer);
      watchTimer = setTimeout(() => { if (!e.sender.isDestroyed()) e.sender.send('fs-changed'); }, 300);
    });
    watcher.on('error', () => { try { watcher.close(); } catch {} watcher = null; });
  } catch { watcher = null; }
});

ipcMain.handle('aliases', () => aliases);
ipcMain.handle('setAlias', (_e, p, name) => {
  if (!inRoot(p)) return aliases;
  const n = String(name ?? '').trim().slice(0, 100);
  if (n) aliases[path.resolve(p)] = n; else delete aliases[path.resolve(p)];
  saveAliases(); return aliases;
});

ipcMain.handle('scan', () => ({ root: ROOT, projects: scanRoot(ROOT) }));
// ディスク使用量(Finder の「ディスク上の容量」に近い値)。node_modules など除外フォルダも含めて du で数える(読み取りのみ)。
// 重いので、画面表示とは別に呼ばれる。停止条件: 1フォルダ120秒で打ち切り(そのフォルダは結果に含めない)。
ipcMain.handle('diskSizes', async () => {
  const dirs = [], hidden = []; let fileBytes = 0;
  try {
    for (const e of fs.readdirSync(ROOT, { withFileTypes: true })) {
      const p = path.join(ROOT, e.name);
      if (e.isDirectory()) (e.name.startsWith('.') ? hidden : dirs).push(p);
      else { try { fileBytes += fs.lstatSync(p).size; } catch {} }   // 直下のファイル・リンク
    }
  } catch {}
  const sizes = {}, hid = {};
  const one = (d, into) => new Promise((res) => execFile('du', ['-sk', '-P', d], { timeout: 120000, maxBuffer: 1 << 20 }, (_err, so) => {
    const kb = parseInt(String(so || '').split('\t')[0], 10);
    if (Number.isFinite(kb)) into[d] = kb * 1024;   // 権限エラーが一部あっても、数えられた分は使う
    res();
  }));
  const jobs = [...dirs.map((d) => [d, sizes]), ...hidden.map((d) => [d, hid])]; let i = 0;
  const worker = async () => { while (i < jobs.length) { const [d, into] = jobs[i++]; await one(d, into); } };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // 「その他」= 直下のファイル + . で始まるフォルダ(.venv など)。プロジェクト一覧には出ない分。
  return { sizes, other: fileBytes + Object.values(hid).reduce((x, y) => x + y, 0) };
});
// 読み込むフォルダの変更(ユーザーがメニューで明示したときだけ)。反映のためアプリを再起動する。
async function chooseRoot(reset) {
  let r = DEFAULT_ROOT;
  if (!reset) {
    const d = await dialog.showOpenDialog(mainWin, { title: 'Konoha で見るフォルダを選ぶ', properties: ['openDirectory', 'createDirectory'], defaultPath: ROOT });
    if (d.canceled || !d.filePaths[0]) return;
    r = path.resolve(d.filePaths[0]);
    if (r === path.parse(r).root || r === os.homedir()) {
      dialog.showMessageBox(mainWin, { type: 'warning', buttons: ['OK'], message: 'そのフォルダは選べません', detail: 'ホームフォルダやディスク全体ではなく、プロジェクトをまとめたフォルダを選んでください。' });
      return;
    }
  }
  if (r === ROOT) return;
  if (termHost && !termHost.confirmStop('切り替える')) return;
  saveRoot(r); app.relaunch(); app.exit(0);
}
ipcMain.handle('listDir', (_e, p) => (realInRoot(p) ? listDir(fs.realpathSync(p)) : []));
ipcMain.handle('readText', (_e, p) => {
  if (!realInRoot(p)) return null; // シンボリックリンクの先が読み込みフォルダの外なら読まない
  let fd = null;
  try {
    const rp = fs.realpathSync(p);
    const st = fs.statSync(rp);
    if (!st.isFile()) return null;
    fd = fs.openSync(rp, 'r');
    const buf = Buffer.alloc(Math.min(st.size, MAX_READ));
    fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.toString('utf8');
  } catch { return null; }
  finally { if (fd !== null) try { fs.closeSync(fd); } catch {} }
});
ipcMain.handle('favicon', (_e, p) => (realInRoot(p) ? faviconFor(fs.realpathSync(p)) : null));
// 編集用アプリ: settings.json の "editor"(アプリ名)> 入っているコードエディタ > 既定のテキストエディタ。
// 既定の TextEdit は .html を整形表示(リッチテキスト)で開いてしまうので、最後の手段にする。
const EDITORS = ['Visual Studio Code', 'Cursor', 'Zed', 'Sublime Text', 'CotEditor', 'Nova', 'BBEdit', 'TextMate'];
// "editor" は .app のフルパス(メニューで選んだもの)か、アプリ名(手書き)。
function editorApp() {
  let want = null;
  try { want = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).editor; } catch {}
  if (IS_WIN) return winEditor(want, process.env, fs.existsSync);
  const has = (n) => [`/Applications/${n}.app`, path.join(os.homedir(), 'Applications', `${n}.app`)].some((x) => fs.existsSync(x));
  if (typeof want === 'string' && path.isAbsolute(want) && want.endsWith('.app') && fs.existsSync(want)) return { app: want, chosen: true };
  if (typeof want === 'string' && /^[\w .-]+$/.test(want) && has(want)) return { app: want, chosen: true };
  const auto = EDITORS.find(has);
  return { app: auto || null, chosen: false };
}
const editorArgs = () => { const e = editorApp(); return e.app ? ['-a', e.app] : ['-t']; };
const editorLabel = () => { const e = editorApp(); return e.app ? path.basename(e.app, IS_WIN ? '.exe' : '.app') : '既定(TextEdit)'; };
async function chooseEditor(reset) {
  if (!reset) {
    const d = await dialog.showOpenDialog(mainWin, { title: '「エディタで開く」に使うアプリを選ぶ', defaultPath: IS_WIN ? process.env.ProgramFiles : '/Applications', properties: ['openFile'], filters: [{ name: 'アプリケーション', extensions: [IS_WIN ? 'exe' : 'app'] }] });
    if (d.canceled || !d.filePaths[0] || !(IS_WIN ? isExe(d.filePaths[0]) : d.filePaths[0].endsWith('.app'))) return;
    saveSettings({ editor: d.filePaths[0] });
  } else saveSettings({ editor: undefined });
  buildMenu();
}
// テキストエディタで開く(macOS の open -t = 既定のテキストエディタ)。ブラウザでなく編集用に開く。
ipcMain.handle('editFile', (_e, p) => {
  if (!realInRoot(p)) return;
  const real = fs.realpathSync(p);
  try { if (!fs.statSync(real).isFile()) return; } catch { return; }
  const done = (err) => { if (err) console.error('editFile failed:', err.message); };
  if (IS_WIN) openDetached(spawn, editorApp().app, real, done); // Konoha を終了してもエディタは残す
  else execFile('open', [...editorArgs(), real], done);
});
ipcMain.handle('reveal', (_e, p) => { if (realInRoot(p)) shell.showItemInFolder(fs.realpathSync(p)); });
// 外部リンクは、アプリ本体(メインフレーム)からの明示操作だけ直接開く
ipcMain.handle('openExternal', (e, url) => {
  if (!/^https?:\/\//i.test(String(url)) || (e.senderFrame && e.senderFrame.parent)) return false;
  shell.openExternal(String(url)); return true;
});

// 表示枠のページが外部サイトを開こうとしたときは、確認ダイアログを挟む(勝手にブラウザを開かせない)
let confirming = false;
async function confirmExternal(win, url) {
  if (confirming) return; confirming = true;
  try {
    const { response } = await dialog.showMessageBox(win, { type: 'question', buttons: ['ブラウザで開く', 'キャンセル'], defaultId: 1, cancelId: 1, message: '表示中のページが外部サイトを開こうとしています', detail: String(url).slice(0, 300) });
    if (response === 0) shell.openExternal(url);
  } finally { setTimeout(() => { confirming = false; }, 1500); }
}

// ---- 表示枠(iframe)の履歴 ----
let mainWin = null, baseIdx = null, awaitInitial = false;
let termHost = null; // 内蔵ターミナル(macOS のみ)
const navIdx = (wc) => { try { return wc.navigationHistory.getActiveIndex(); } catch { return 0; } };
function sendDepth(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.send('frame-depth', baseIdx === null ? 0 : Math.max(0, navIdx(win.webContents) - baseIdx));
}
const childFrame = () => { try { return mainWin.webContents.mainFrame.frames.find((f) => /^konoha:/i.test(f.url)) || null; } catch { return null; } };
ipcMain.on('frame-reset', () => { baseIdx = null; awaitInitial = true; sendDepth(mainWin); });
ipcMain.on('frame-back', () => {
  const wc = mainWin && mainWin.webContents;
  if (!wc || baseIdx === null || navIdx(wc) <= baseIdx || !wc.navigationHistory.canGoBack()) return;
  wc.navigationHistory.goBack();
  setTimeout(() => sendDepth(mainWin), 300);
});
ipcMain.on('frame-reload', () => { const f = childFrame(); if (f) f.reload(); }); // 開いているページをそのまま読み直す

// アプリケーションメニュー(日本語)。⌘F / ⌘P は表示枠にフォーカスがあっても効くよう before-input-event 側で処理するため、
// ここでは registerAccelerator: false でショートカットの表示だけ行う。
function buildMenu() {
  const send = (id) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(id); };
  const act = (id) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('ctx-action', id); };
  const t = [
    { label: 'Konoha', submenu: [
      { role: 'about', label: 'Konoha について' }, { type: 'separator' },
      ...TOOLS.map((id) => ({ label: `${AGENT_NAMES[id]} を使う`, type: 'checkbox', checked: agents[id], click: (mi) => setAgent(id, mi.checked) })),
      { type: 'separator' },
      { role: 'services', label: 'サービス' }, { type: 'separator' },
      { role: 'hide', label: 'Konoha を隠す' }, { role: 'hideOthers', label: 'ほかを隠す' }, { role: 'unhide', label: 'すべてを表示' }, { type: 'separator' },
      { role: 'quit', label: 'Konoha を終了' } ] },
    { label: 'ファイル', submenu: [
      { label: 'PDF として書き出す…', accelerator: 'CmdOrCtrl+P', registerAccelerator: false, click: () => send('print') },
      { type: 'separator' },
      { label: IS_WIN ? REVEAL : 'Finder で表示', click: () => act('reveal') },
      { type: 'separator' },
      { label: `エディタを選ぶ…(現在: ${editorLabel()})`, click: () => chooseEditor(false) },
      { label: '標準のエディタに戻す(自動で探す)', enabled: editorApp().chosen, click: () => chooseEditor(true) },
      { type: 'separator' },
      { label: 'Konoha で見るフォルダを選ぶ…', click: () => chooseRoot(false) },
      { label: '標準のフォルダ(~/Konoha)に戻す', enabled: ROOT !== DEFAULT_ROOT, click: () => chooseRoot(true) },
      { type: 'separator' },
      { role: 'close', label: 'ウインドウを閉じる' } ] },
    { label: '編集', submenu: [
      { role: 'undo', label: '取り消す' }, { role: 'redo', label: 'やり直す' }, { type: 'separator' },
      { role: 'cut', label: 'カット' }, { role: 'copy', label: 'コピー' }, { role: 'paste', label: 'ペースト' }, { role: 'selectAll', label: 'すべてを選択' }, { type: 'separator' },
      { label: 'ページ内を検索…', accelerator: 'CmdOrCtrl+F', registerAccelerator: false, click: () => { mainWin?.webContents.focus(); send('find-open'); } } ] },
    { label: '表示', submenu: [
      { label: '戻る', click: () => act('back') },
      { label: '再読み込み(フォルダを再スキャン)', click: () => act('reload') },
      { label: 'ソースの表示 / 切り替え', click: () => act('source') },
      { label: 'ページの JavaScript を実行する', type: 'checkbox', checked: jsOn, click: (mi) => setJs(mi.checked) },
      ...(termHost ? [{ label: 'ターミナルを表示 / 隠す', accelerator: 'CmdOrCtrl+J', click: () => termHost.toggle() }] : []),
      { type: 'separator' },
      { role: 'resetZoom', label: '実際のサイズ' }, { role: 'zoomIn', label: '拡大' }, { role: 'zoomOut', label: '縮小' },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'フルスクリーンにする' },
      { type: 'separator' },
      { role: 'toggleDevTools', label: '開発者ツール' } ] },
    { label: 'ウインドウ', submenu: [
      { role: 'minimize', label: 'しまう' }, { role: 'zoom', label: '拡大 / 縮小(ウインドウ)' }, { type: 'separator' }, { role: 'front', label: 'すべてを手前に移動' } ] },
  ];
  // Mac 専用の項目(サービス / 隠す / すべてを手前に)は Windows では出さない
  if (IS_WIN) {
    const macOnly = ['services', 'hide', 'hideothers', 'unhide', 'front'];
    for (const top of t) top.submenu = top.submenu.filter((i) => !macOnly.includes(String(i.role).toLowerCase()))
      .filter((i, n, a) => i.type !== 'separator' || (n > 0 && n < a.length - 1 && a[n - 1].type !== 'separator'));
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, title: 'Konoha',
    // macOS: 内蔵ターミナルの背景を透かせるよう透明ウィンドウにする。タイトルバーは透けないように画面側で描く。
    ...(process.platform === 'darwin' ? { transparent: true, backgroundColor: '#00000000', titleBarStyle: 'hidden' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  const send = (id) => win.webContents.send('ctx-action', id);
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !isMod(process.platform === 'darwin', i.meta, i.control) || i.alt || i.shift) return;
    if (i.key.toLowerCase() === 'f') { e.preventDefault(); win.webContents.send('find-open'); }
    else if (i.key.toLowerCase() === 'p') { e.preventDefault(); win.webContents.send('print'); }
  });
  win.webContents.on('found-in-page', (_e, r) => win.webContents.send('find-result', { n: r.matches, i: r.activeMatchOrdinal }));
  win.webContents.on('context-menu', (_e, params) => {
    if (params.isEditable) {
      Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]).popup({ window: win });
      return;
    }
    const t = viewMenu(params.selectionText);
    Menu.buildFromTemplate(t).popup({ window: win });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) confirmExternal(win, url); return { action: 'deny' }; });
  // アプリ本体は index.html から動かさない(ファイルのドロップ等による file:// への遷移を禁止)
  const appUrl = pathToFileURL(path.join(__dirname, 'index.html')).toString();
  win.webContents.on('will-navigate', (e, url) => { if (url !== appUrl) e.preventDefault(); });
  // 表示枠内のリンク: 外部(http/https)は確認のうえ既定ブラウザで開く。フレーム内では読み込まない。
  win.webContents.on('will-frame-navigate', (e) => {
    if (/^https?:/i.test(e.url)) { e.preventDefault(); if (!e.isMainFrame) confirmExternal(win, e.url); return; }
    // 表示枠のページ内の .md リンクは、枠の中で生テキストを開かず、Konoha の Markdown ビューアで開く
    if (!e.isMainFrame && /^konoha:/i.test(e.url) && /\.(md|markdown)(\?|#|$)/i.test(e.url)) {
      e.preventDefault();
      const p = pathFromViewUrl(e.url);
      if (p) win.webContents.send('open-md', p);
    }
  });
  // 表示枠(iframe)の戻る履歴は、自前のスタックではなく Chromium のセッション履歴(navigationHistory)を使う。
  // リンク、#ハッシュ、pushState、location.replace などを、ブラウザと同じ扱いで戻れる。
  mainWin = win;
  const onChildNav = (pid, rid) => {
    try {
      const f = webFrameMain.fromId(pid, rid), top = win.webContents.mainFrame;
      if (!f || !f.parent || f.parent.routingId !== top.routingId || f.parent.processId !== top.processId) return; // 直下の iframe だけ
      if (awaitInitial) { awaitInitial = false; baseIdx = navIdx(win.webContents); } // 最初の読み込みは「戻る」の起点
      sendDepth(win);
    } catch {}
  };
  win.webContents.on('did-frame-navigate', (_e, url, _c, _t, isMainFrame, pid, rid) => { if (!isMainFrame && /^konoha:/i.test(url)) onChildNav(pid, rid); });
  win.webContents.on('did-navigate-in-page', (_e, url, isMainFrame, pid, rid) => { if (!isMainFrame) onChildNav(pid, rid); });
  termHost?.attach(win);
  win.loadFile(path.join(__dirname, 'index.html'));
}

// 「Konoha について」: Electron ではなく Konoha 自身の名前とバージョン(package.json)を出す
try {
  const v = require('../package.json').version;
  app.setAboutPanelOptions({ applicationName: 'Konoha', applicationVersion: v, version: '', credits: 'フォルダの中のプロジェクトを見るためのビュワー(読み取り専用)' });
} catch {}
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false)); // カメラ/位置情報などの権限要求は全て拒否
  session.defaultSession.setPermissionCheckHandler(() => false);
  if (process.platform === 'darwin') termHost = createTermHost({
    electron: require('electron'),
    // 対象は読み込みフォルダ配下のフォルダ(実体のパスで判定)に限る。直下そのものは不可。
    resolveDir: (p) => { try { const r = fs.realpathSync(String(p)); return r !== ROOT_REAL && realInRoot(r) && fs.statSync(r).isDirectory() ? r : null; } catch { return null; } },
    enabled: () => enabledTools(agents),
    load: () => { try { return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')).terminal; } catch { return null; } },
    save: (t) => saveSettings({ terminal: t }),
    openExternal: confirmExternal,
  });
  loadAliases(); loadDescs(); loadOrder(); loadPins(); loadUi(); protocol.handle('konoha', serveLocal); createWindow(); buildMenu(); });
app.on('window-all-closed', () => app.quit());
