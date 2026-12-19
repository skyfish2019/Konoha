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
module.exports = { titleOf, titleFor };
