// OS による違い(パスの区切り文字・修飾キー)。レンダラと main で共用する。
(() => {
  // C:\… または \\server\share\… を Windows のパスとみなす。Mac のファイル名に含まれる \ は区切りにしない。
  const isWinPath = (p) => /^([A-Za-z]:[\\/]|\\\\)/.test(p);
  const lastSep = (p) => (isWinPath(p) ? Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) : p.lastIndexOf('/'));
  const dirOf = (p) => p.slice(0, lastSep(p));
  const baseName = (p) => p.slice(lastSep(p) + 1);
  const safeDec = (s) => { try { return decodeURIComponent(s); } catch { return s; } }; // 裸の % などで例外にしない
  // dir を起点に相対参照 rel を解決する。戻り値は dir と同じ形式のパス。
  function resolveRel(dir, rel) {
    const win = isWinPath(dir);
    const d = win ? dir.replace(/\\/g, '/') : dir;
    const base = (d.startsWith('/') ? '' : '/') + d.split('/').map(encodeURIComponent).join('/') + '/';
    if (win) rel = rel.replace(/\\|%5c/gi, '/'); // 相対参照側の \ も区切りとして扱う
    let out;
    try { out = safeDec(new URL(rel, 'konoha://local' + base).pathname); } catch { return null; }
    if (!win) return out;
    return out.replace(/^\/(?=[A-Za-z]:)/, '').replace(/\//g, '\\');
  }
  // 再読み込みの対象外にする変更(fs.watch が返す相対パス。Windows は \ 区切り)
  const isNoise = (f) => /(^|[\\/])(\.git|node_modules|\.DS_Store)([\\/]|$)/.test(String(f));
  // ショートカットの修飾キー: Mac は ⌘、それ以外は Ctrl
  const isMod = (mac, meta, ctrl) => !!(mac ? meta : ctrl);

  // 左の一覧の印: path のフォルダで実行中なら here、その中のフォルダで実行中なら inside にツール名を入れる
  function runMark(path, list) {
    const pick = (ok) => [...new Set(list.filter((s) => ok(s.dir)).map((s) => s.tool))];
    return { here: pick((d) => d === path), inside: pick((d) => d.startsWith(path + '/')) };
  }

  const api = { isWinPath, dirOf, baseName, resolveRel, isNoise, isMod, runMark };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.plat = api;
})();
