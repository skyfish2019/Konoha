// 読み取り専用スキャナ。書き込み・削除は一切しない。
const fs = require('fs');
const path = require('path');

const EXCLUDE = new Set([
  'node_modules', '.git', '_venv', 'py38', 'py39', 'anaconda3-2020.11', '.venv', 'venv',
  '__pycache__', '.DS_Store', 'ComfyUI', 'InvokeAI', 'openpose', 'tf-pose-estimation',
  'Pods', 'build', 'dist', '.build', 'DerivedData'
]);
const MAX_FILES = 2000; // 1プロジェクトあたりの走査上限(停止条件)
const MAX_DEPTH = 4;
const DAYS_KEEP = 371; // 活動量(日別)を残す日数(約53週)
const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

function isExcluded(name) { return EXCLUDE.has(name); }

function walkCount(dir, depth, state) {
  if (depth > MAX_DEPTH || state.count >= MAX_FILES) return;
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (state.count >= MAX_FILES) { state.truncated = true; return; }
    if (isExcluded(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) walkCount(p, depth + 1, state);
    else if (e.isFile()) {
      state.count++;
      try {
        const st = fs.statSync(p);
        state.size += st.size;
        if (st.mtimeMs > state.latest) state.latest = st.mtimeMs;
        const born = Math.min(st.mtimeMs, st.birthtimeMs > 0 ? st.birthtimeMs : Infinity);
        if (born < state.started) state.started = born;
        if (st.mtimeMs >= state.since) { const k = dayKey(st.mtimeMs); state.days[k] = (state.days[k] || 0) + 1; }
      } catch {}
    }
  }
}

function scanProject(root, name) {
  const dir = path.join(root, name);
  let top = [];
  try { top = fs.readdirSync(dir); } catch {}
  const state = { count: 0, size: 0, latest: 0, truncated: false, started: Infinity, days: {}, since: Date.now() - DAYS_KEEP * 86400000 };
  walkCount(dir, 0, state);
  let mtime = 0, dirBorn = Infinity;
  try { const s = fs.statSync(dir); mtime = s.mtimeMs; if (s.birthtimeMs > 0) dirBorn = s.birthtimeMs; } catch {}
  // 開始日の推定: (名前に日付がなければ)ファイルとフォルダの「作成日・更新日」のうち一番古いもの(コピーや移動で新しくなることがある)
  // フォルダ名が YYYYMMDD- で始まるときは、その日付を開始日とする(取り込んだ古いファイルに引きずられないため)
  const nm = /^(20\d\d)(\d\d)(\d\d)-/.exec(name);
  const named = nm ? new Date(+nm[1], +nm[2] - 1, +nm[3]) : null;
  const nameOk = named && named.getMonth() === +nm[2] - 1 ? named.getTime() : null;
  const started = nameOk ?? Math.min(state.started, dirBorn, mtime || Infinity);
  return {
    name,
    path: dir,
    hasReadme: top.some((n) => /^readme/i.test(n)),
    hasClaudeMd: top.includes('CLAUDE.md'),
    hasIndexHtml: top.includes('index.html'),
    fileCount: state.count,
    size: state.size,
    truncated: state.truncated,
    updated: state.latest || mtime,
    started: Number.isFinite(started) ? started : 0,
    days: state.days,
  };
}

function scanRoot(root) {
  let ents;
  try { ents = fs.readdirSync(root, { withFileTypes: true }); } catch { return []; }
  return ents
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !isExcluded(e.name))
    .map((e) => scanProject(root, e.name));
}

function listDir(dir) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return ents
    .filter((e) => !e.name.startsWith('.') && !isExcluded(e.name) && !e.isSymbolicLink())
    .map((e) => ({ name: e.name, path: path.join(dir, e.name), dir: e.isDirectory() }))
    .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
}

module.exports = { scanRoot, listDir, isExcluded, EXCLUDE };
