// index.html の <title> を取り出す(読み取り専用)。
const fs = require('fs');
const path = require('path');
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };
function titleOf(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html));
  if (!m) return null;
  const t = m[1].replace(/&(#39|amp|lt|gt|quot|nbsp);/g, (_, k) => ENT[k]).replace(/\s+/g, ' ').trim().slice(0, 100);
  return t || null;
}
function titleFor(dir) {
  try { return titleOf(fs.readFileSync(path.join(dir, 'index.html'), 'utf8').slice(0, 16 * 1024)); } catch { return null; }
}
// <meta name="description" content="..."> を取り出す(属性の順序・引用符の違いに対応)。読み取り専用。
function descOf(html) {
  const attr = (tag, k) => { const m = new RegExp('\\b' + k + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>"\']+))', 'i').exec(tag); return m ? (m[1] ?? m[2] ?? m[3]) : null; };
  for (const m of String(html).matchAll(/<meta\b[^>]*>/gi)) {
    if (String(attr(m[0], 'name')).toLowerCase() !== 'description') continue;
    const c = attr(m[0], 'content'); if (c == null) continue;
    const t = c.replace(/&(#39|amp|lt|gt|quot|nbsp);/g, (_, k) => ENT[k]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/\s+/g, ' ').trim().slice(0, 300);
    return t || null;
  }
  return null;
}
function descFor(dir) {
  try { return descOf(fs.readFileSync(path.join(dir, 'index.html'), 'utf8').slice(0, 16 * 1024)); } catch { return null; }
}
module.exports = { titleOf, titleFor, descOf, descFor };
