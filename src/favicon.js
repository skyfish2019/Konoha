// index.html の favicon を data URI で返す(読み取り専用)。
const fs = require('fs');
const path = require('path');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };
const MAX_BYTES = 256 * 1024;

function findHref(html) {
  const links = html.match(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi) || [];
  let icon = null, apple = null;
  for (const l of links) {
    const rel = (l.match(/\brel\s*=\s*(["'])(.*?)\1/i) || [])[2];
    const href = (l.match(/\bhref\s*=\s*(["'])(.*?)\1/i) || [])[2];
    if (!rel || !href) continue;
    const r = rel.toLowerCase();
    if (/\bicon\b/.test(r) && !r.includes('apple') && !icon) icon = href;
    else if (r.includes('apple-touch-icon') && !apple) apple = href;
  }
  return icon || apple;
}

function faviconFor(dir) {
  try {
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8').slice(0, 64 * 1024);
    let href = findHref(html);
    if (href && href.startsWith('data:image/') && href.length < MAX_BYTES) return href;
    if (!href && fs.existsSync(path.join(dir, 'favicon.ico'))) href = 'favicon.ico';
    if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null; // 外部URLは対象外
    const file = path.resolve(dir, decodeURIComponent(href.split(/[?#]/)[0]).replace(/^\//, ''));
    if (!file.startsWith(path.resolve(dir) + path.sep)) return null; // プロジェクト外は読まない
    const mime = MIME[path.extname(file).toLowerCase()];
    const realFile = fs.realpathSync(file), realDir = fs.realpathSync(dir);
    if (!realFile.startsWith(realDir + path.sep)) return null; // シンボリックリンクでプロジェクト外へ出る画像は読まない
    const st = fs.statSync(realFile);
    if (!mime || !st.isFile() || st.size > MAX_BYTES) return null;
    return `data:${mime};base64,${fs.readFileSync(realFile).toString('base64')}`;
  } catch { return null; }
}

module.exports = { faviconFor, findHref };
