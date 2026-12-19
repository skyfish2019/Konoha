// 全文検索(読み取り専用)。md / txt / html を総当たりで探す。インデックスは持たない。
// 停止条件: 結果数・走査ファイル数・時間・1ファイルのサイズに上限を置く。
const fs = require('fs');
const path = require('path');
const { EXCLUDE } = require('./scanner');

const EXT = /\.(md|markdown|txt|html?)$/i;
const HTML = /\.html?$/i;
const LIMITS = { maxResults: 500, maxCollect: 5000, maxFiles: 60000, maxBytes: 512 * 1024, timeMs: 20000 };
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

// HTML は本文だけを検索する(script / style / タグ / コメントは除く)
function htmlText(s) {
  return s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')
    .replace(/&(#39|amp|lt|gt|quot|nbsp);/g, (_, k) => ENT[k]);
}
const terms = (q) => String(q).toLowerCase().split(/\s+/).filter(Boolean);
function countOf(hay, t) { let n = 0, i = -1; while ((i = hay.indexOf(t, i + 1)) !== -1 && n < 999) n++; return n; }

// md 先頭の YAML フロントマターから投稿日を取る(created / date / published / 投稿日 / 作成日)。
// 例: created: 2018-06-02 15:37:00 。タイムゾーン指定が無ければ手元の時刻として読む。取れなければ null。
const DATE_KEYS = ['created', 'date', 'published', '投稿日', '作成日'];
function frontMatter(text) {
  const m = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { date: null, body: text };
  let date = null;
  for (const k of DATE_KEYS) {
    const l = new RegExp('^' + k + '\\s*:\\s*["\']?(\\d{4})[-/.](\\d{1,2})[-/.](\\d{1,2})(?:[T ]+(\\d{1,2}):(\\d{2})(?::(\\d{2}))?)?', 'm').exec(m[1]);
    if (!l) continue;
    const d = new Date(+l[1], +l[2] - 1, +l[3], +(l[4] || 0), +(l[5] || 0), +(l[6] || 0));
    if (!isNaN(d)) { date = d.getTime(); break; }
  }
  return { date, body: text.slice(m[0].length) };
}

// テキスト1件を調べる。全語を含まなければ null(AND 検索)。
function matchText(text, ts) {
  const low = text.toLowerCase();
  let hits = 0;
  for (const t of ts) { const n = countOf(low, t); if (!n) return null; hits += n; }
  const { date, body } = frontMatter(text); // 検索はタグなど先頭部分も含めて全文。表示(1行目・抜粋)は本文から。
  const src = body.toLowerCase().includes(ts[0]) ? body : text;
  const flat = src.replace(/\s+/g, ' ');
  const at = flat.toLowerCase().indexOf(ts[0]);
  const from = Math.max(0, at - 40);
  const snippet = (from ? '…' : '') + flat.slice(from, at + ts[0].length + 80).trim();
  const head = (body.split(/\r?\n/).map((l) => l.replace(/^[#>\s*-]+/, '').trim()).find(Boolean) || '').slice(0, 80);
  return { hits, snippet, head, date };
}

async function searchRoot(root, q, limits = {}) {
  const L = { ...LIMITS, ...limits };
  const ts = terms(q);
  const t0 = Date.now();
  const out = { results: [], scanned: 0, truncated: false, ms: 0 };
  if (!ts.length) return out;
  const stop = () => out.results.length >= L.maxCollect || out.scanned >= L.maxFiles || Date.now() - t0 > L.timeMs;
  const queue = [root];
  const files = [];
  async function checkFile(full, st) {
    out.scanned++;
    let raw; try { raw = await fs.promises.readFile(full, 'utf8'); } catch { return; }
    const text = HTML.test(full) ? htmlText(raw) : raw;
    const m = matchText(text, ts);
    if (!m) return;
    out.results.push({ path: full, rel: path.relative(root, full), name: path.basename(full), mtime: st.mtimeMs, ...m });
  }
  while (queue.length && !stop()) {
    const dir = queue.pop();
    let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { continue; }
    const batch = [];
    for (const e of ents) {
      if (e.isSymbolicLink()) continue; // リンクは辿らない
      if (e.isDirectory()) { if (!EXCLUDE.has(e.name) && !e.name.startsWith('.')) queue.push(path.join(dir, e.name)); continue; }
      if (!e.isFile() || !EXT.test(e.name) || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      batch.push((async () => { try { const st = await fs.promises.stat(full); if (st.size <= L.maxBytes && !stop()) await checkFile(full, st); } catch {} })());
    }
    await Promise.all(batch);
  }
  out.truncated = stop() && queue.length > 0; // 集め切れずに止めたときだけ
  out.total = out.results.length;
  // 並びは投稿日(無ければ更新日)の新しい順。上限で切るのも新しいほうを残す。
  out.results.sort((a, b) => (b.date ?? b.mtime) - (a.date ?? a.mtime));
  out.results = out.results.slice(0, L.maxResults);
  out.ms = Date.now() - t0;
  return out;
}
module.exports = { frontMatter, searchRoot, matchText, htmlText, terms };
