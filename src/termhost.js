// 内蔵ターミナル(macOS のみ)の main 側。端末は専用の WebContentsView に表示し、入力はその画面からしか受け付けない。
// Markdown / HTML を表示する本体の画面は「対象フォルダ」と「置き場所の矩形」を知らせるだけで、起動も入力もできない。
const path = require('path');
const { TOOLS } = require('./terminal');
const { cleanLook } = require('./term/look');
const { toRadius, setWindowBlur } = require('./winblur');

const MAX_SESSIONS = 8;
const KILL_WAIT = 3000;
const MIN_HEIGHT = 120, DEF_HEIGHT = 300, MAX_HEIGHT = 2000;
const clampHeight = (h) => (Number.isFinite(h) ? Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, h))) : DEF_HEIGHT);

// 起動の組み立て。コマンドは固定の2つだけで、フォルダはコマンド文字列に入れず cwd と環境変数で渡す(注入対策)。
// .zshrc などが cd することがあるので、設定を読み込んだ後で改めて対象フォルダへ移動する。
// Finder から起動したアプリは PATH や LANG が足りないので、ログイン + 対話シェル経由にする。
function spawnSpec(dir, tool, env = process.env) {
  if (!TOOLS.includes(tool)) throw new Error('bad tool');
  if (typeof dir !== 'string' || !dir.startsWith('/') || /\0/.test(dir)) throw new Error('bad path');
  const e = { ...env, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Konoha' };
  if (!e.LANG && !e.LC_ALL && !e.LC_CTYPE) e.LANG = 'ja_JP.UTF-8';
  delete e.CLAUDECODE; delete e.CLAUDE_CODE_ENTRYPOINT; // Claude Code の中から Konoha を起動しても、入れ子扱いにしない
  e.KONOHA_DIR = dir;
  return { file: e.SHELL || '/bin/zsh', args: ['-ilc', 'cd -- "$KONOHA_DIR" && ' + tool], options: { name: 'xterm-256color', cols: 80, rows: 24, cwd: dir, env: e } };
}

// 「ターミナル」を開いたときに自動で起動するもの。指定が無ければ Claude Code。
const cleanAuto = (v) => (v === 'off' || TOOLS.includes(v) ? v : 'claude');

// deps: { electron, resolveDir(p) → 実体パス or null, enabled() → ['claude', ...], load() → {open,height}, save(obj), openExternal(win, url) }
function createTermHost(deps) {
  const { ipcMain, WebContentsView, dialog, Menu } = deps.electron;
  let win = null, view = null, ready = false, target = null, rect = null, nextId = 1, pty = null;
  let viewBlurred = 0;
  let picks = 0, wantFocus = false, drag = null, radius = 0, wantStart = false;
  const sessions = new Map(); // id → { id, dir, tool, proc(null=終了済み) }
  const saved = deps.load() || {};
  const layout = { open: !!saved.open, height: clampHeight(saved.height), look: cleanLook(saved.look), auto: cleanAuto(saved.auto) };

  const alive = (wc) => wc && !wc.isDestroyed();
  const toView = (ch, v) => { if (view && ready && alive(view.webContents)) view.webContents.send(ch, v); };
  const toMain = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
  const running = () => [...sessions.values()].filter((s) => s.proc);
  const listed = new Map(); // 実体パス → 本体の画面が使っているパス(シンボリックリンクの場合に違う)
  const runningDirs = () => running().map((s) => ({ dir: listed.get(s.dir) || s.dir, tool: s.tool }));
  const snapshot = () => ({
    picks,
    target: target && { dir: target, name: path.basename(target) },
    tools: deps.enabled(),
    sessions: [...sessions.values()].map((s) => ({ id: s.id, dir: s.dir, name: path.basename(s.dir), tool: s.tool, running: !!s.proc })),
  });
  // 本体の画面(左の一覧)には、実行中のフォルダとツールだけを知らせる
  const update = () => { toView('term:state', snapshot()); toMain('term-running', runningDirs()); };

  // 透けた後ろをぼかす。効果はウィンドウ全体の下地にかかるが、端末以外は塗ってあるので端末の背景にだけ見える。
  function blur(show) {
    const next = show && layout.look.opacity < 100 ? toRadius(layout.look.blur) : 0;
    if (next === radius || !win || win.isDestroyed()) return;
    if (setWindowBlur(win, next)) radius = next;
  }

  function place() {
    if (!view) return;
    const show = layout.open && !!rect;
    blur(show);
    view.setVisible(show);
    if (show) view.setBounds(rect);
    if (show && wantFocus) { wantFocus = false; view.webContents.focus(); }
  }

  function ensureView() {
    if (view || !win) return;
    view = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'term', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    view.setBackgroundColor('#00000000'); // 半透明の背景は端末の画面の CSS で塗る
    const wc = view.webContents;
    wc.on('blur', () => { viewBlurred = Date.now(); });
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    wc.on('will-navigate', (e) => e.preventDefault()); // ファイルのドロップ等で端末の画面を差し替えさせない
    wc.on('context-menu', () => Menu.buildFromTemplate([{ role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }]).popup({ window: win }));
    wc.on('render-process-gone', () => { killAll(); destroyView(); layout.open = false; apply(); });
    win.contentView.addChildView(view);
    view.setVisible(false);
    wc.loadFile(path.join(__dirname, 'term', 'term.html'));
  }
  function destroyView() {
    if (!view) return;
    blur(false);
    try { win.contentView.removeChildView(view); view.webContents.close(); } catch {}
    view = null; ready = false;
  }

  function apply(save = true) {
    if (save) deps.save({ ...layout });
    if (layout.open) ensureView();
    toMain('term-layout', { open: layout.open, height: layout.height });
    place();
  }
  // 開く操作のときだけ、自動起動するツールを1回だけ取り出す(フォルダの切り替えやアプリの起動では起動しない)
  function takeAuto() {
    const tool = wantStart && target && deps.enabled().includes(layout.auto) ? layout.auto : null;
    wantStart = false; return tool;
  }
  function setOpen(open) {
    layout.open = !!open; wantFocus = layout.open; wantStart = layout.open; apply();
    if (ready) { const tool = takeAuto(); if (tool) toView('term:auto', tool); } // 読み込み中なら term:ready で渡す
    if (!layout.open && alive(win?.webContents)) win.webContents.focus();
  }

  function kill(s) {
    if (!s.proc) return;
    const p = s.proc; s.proc = null;
    let exited = false; p.onExit(() => { exited = true; });
    try { p.kill(); } catch {}
    setTimeout(() => { if (!exited) { try { p.kill('SIGKILL'); } catch {} } }, KILL_WAIT).unref?.(); // SIGHUP を無視する場合
  }
  function killAll() { for (const s of sessions.values()) kill(s); sessions.clear(); toMain('term-running', []); }

  // 同じフォルダ × 同じツールは1つ。終了済みなら作り直す。
  function start(tool) {
    if (!target || !deps.enabled().includes(tool)) return null;
    const dir = deps.resolveDir(target); if (!dir) return { error: 'フォルダが見つかりません(名前の変更や削除がないか確認してください)。' };
    for (const s of sessions.values()) {
      if (s.dir !== dir || s.tool !== tool) continue;
      if (s.proc) return { id: s.id };
      sessions.delete(s.id);
    }
    if (running().length >= MAX_SESSIONS) return { error: `同時に実行できるのは ${MAX_SESSIONS} 件までです。どれかを終了してください。` };
    try {
      pty = pty || require('node-pty');
      const spec = spawnSpec(dir, tool);
      const proc = pty.spawn(spec.file, spec.args, spec.options);
      const s = { id: nextId++, dir, tool, proc };
      sessions.set(s.id, s);
      proc.onData((d) => toView('term:data', { id: s.id, data: d }));
      proc.onExit(({ exitCode }) => {
        if (s.proc !== proc) return; // こちらから終了させたもの
        s.proc = null; toView('term:exit', { id: s.id, code: exitCode }); update();
      });
      update();
      return { id: s.id };
    } catch (err) {
      console.error('terminal start failed:', err.message);
      return { error: '起動できませんでした: ' + err.message };
    }
  }

  // 端末の画面からの呼び出しだけを受け付ける
  const fromView = (e) => !!view && e.sender === view.webContents;
  const fromMain = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents;
  const on = (ch, check, fn) => ipcMain.on(ch, (e, ...a) => { if (check(e)) fn(...a); });
  const handle = (ch, check, fn) => ipcMain.handle(ch, (e, ...a) => (check(e) ? fn(...a) : null));

  handle('term:ready', fromView, () => { ready = true; return { ...snapshot(), look: layout.look, auto: layout.auto, start: takeAuto() }; });
  on('term:set-auto', fromView, (v) => { layout.auto = cleanAuto(v); deps.save({ ...layout }); });
  on('term:look', fromView, (l) => { layout.look = cleanLook(l); deps.save({ ...layout }); place(); });
  handle('term:start', fromView, (tool) => start(tool));
  on('term:input', fromView, (id, data) => { const s = sessions.get(id); if (s?.proc && typeof data === 'string') s.proc.write(data); });
  on('term:resize', fromView, (id, cols, rows) => {
    const s = sessions.get(id);
    const ok = (n, min) => Number.isInteger(n) && n >= min && n < 1000;
    if (s?.proc && ok(cols, 2) && ok(rows, 1)) { try { s.proc.resize(cols, rows); } catch {} }
  });
  on('term:close', fromView, (id) => { const s = sessions.get(id); if (s) { kill(s); sessions.delete(id); update(); } });
  on('term:focus', fromView, () => { if (layout.open && rect && win.isFocused()) view.webContents.focus(); });
  on('term:hide', fromView, () => setOpen(false));
  // dy は画面上の移動量(上向きが正)。本体の画面の拡大率で CSS ピクセルに直す。
  on('term:drag-start', fromView, () => { if (rect) drag = { h: rect.height / win.webContents.getZoomFactor() }; });
  on('term:drag', fromView, (dy) => { if (drag && Number.isFinite(dy)) { layout.height = clampHeight(drag.h + dy / win.webContents.getZoomFactor()); apply(false); } });
  on('term:drag-end', fromView, () => { if (drag) { drag = null; deps.save({ ...layout }); } });
  on('term:link', fromView, (url) => { if (/^https?:\/\//i.test(String(url))) deps.openExternal(win, String(url)); });

  handle('term-layout', fromMain, () => ({ open: layout.open, height: layout.height }));
  on('term-toggle', fromMain, () => setOpen(!layout.open));
  handle('term-running', fromMain, runningDirs);
  on('term-target', fromMain, (p) => { const d = deps.resolveDir(p); if (d) { listed.set(d, p); target = d; picks++; update(); } });
  on('term-bounds', fromMain, (b) => {
    const ok = b && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(b[k]) && b[k] >= 0);
    const z = ok ? win.webContents.getZoomFactor() : 1; // CSS ピクセル → ウィンドウ座標
    rect = ok && b.width > 0 && b.height > 0 ? { x: Math.round(b.x * z), y: Math.round(b.y * z), width: Math.round(b.width * z), height: Math.round(b.height * z) } : null;
    place();
  });

  // 実行中のセッションがあれば確認する。true = 止めてよい
  function confirmStop(ok) {
    const n = running().length; if (!n) return true;
    return dialog.showMessageBoxSync(win, { type: 'warning', buttons: [ok, 'キャンセル'], defaultId: 1, cancelId: 1, message: `実行中のターミナルが ${n} 件あります`, detail: '続けると、実行中の Claude Code / Codex も止まります。' }) === 0;
  }

  return {
    confirmStop,
    attach(w) {
      win = w;
      let confirmed = false;
      w.on('close', (e) => {
        if (confirmed) return;
        if (confirmStop('終了する')) confirmed = true; else e.preventDefault();
      });
      // macOS では、別のアプリから戻るとキー入力の宛先が本体の画面になる。離れる前が端末なら端末に戻す。
      // ウィンドウの blur の時点では isFocused() が false なので、直前に端末の画面が blur したかで判定する。
      let refocus = false;
      w.on('blur', () => { refocus = Date.now() - viewBlurred < 200; });
      w.on('focus', () => setImmediate(() => { // 本体の画面にフォーカスが移った後で戻す
        if (refocus && layout.open && rect && view && alive(view.webContents)) view.webContents.focus();
        refocus = false;
      }));
      w.on('closed', () => { killAll(); view = null; ready = false; win = null; rect = null; radius = 0; });
      if (layout.open) ensureView();
    },
    toggle: () => setOpen(!layout.open),
    isOpen: () => layout.open,
    refresh: update, // 「Claude Code を使う」などの切り替えを反映
  };
}

module.exports = { MAX_SESSIONS, clampHeight, cleanAuto, spawnSpec, createTermHost };
