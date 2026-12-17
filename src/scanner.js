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

function isExcluded(name) { return EXCLUDE.has(name); }

function detectKinds(names) {
  const k = [];
  const has = (n) => names.includes(n);
  if (has('package.json')) k.push('Node');
  if (names.some((n) => n.endsWith('.py')) || has('requirements.txt') || has('pyproject.toml')) k.push('Python');
  if (names.some((n) => n.endsWith('.xcodeproj')) || has('project.yml') || has('Package.swift')) k.push('Swift');
  if (names.some((n) => n.endsWith('.ino'))) k.push('Arduino');
  if (has('index.html') || names.some((n) => n.endsWith('.html'))) k.push('Web');
  if (names.some((n) => n.endsWith('.ipynb'))) k.push('Notebook');
  return k.length ? k : ['Other'];
}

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
      } catch {}
    }
  }
}

function scanProject(root, name) {
  const dir = path.join(root, name);
  let top = [];
  try { top = fs.readdirSync(dir); } catch {}
  const state = { count: 0, size: 0, latest: 0, truncated: false };
  walkCount(dir, 0, state);
  let mtime = 0;
  try { mtime = fs.statSync(dir).mtimeMs; } catch {}
  return {
    name,
    path: dir,
    kinds: detectKinds(top),
    hasReadme: top.some((n) => /^readme/i.test(n)),
    hasClaudeMd: top.includes('CLAUDE.md'),
    hasIndexHtml: top.includes('index.html'),
    fileCount: state.count,
    size: state.size,
    truncated: state.truncated,
    updated: state.latest || mtime,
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
