const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { searchRoot, matchText, htmlText, frontMatter } = require('./search');
assert.strictEqual(htmlText('<style>a{}</style><p>A&amp;B</p><!-- x -->'). replace(/\s+/g, ''), 'A&B');
assert.strictEqual(matchText('hello World', ['world', 'nope']), null);
const m = matchText('# 2026-12-19 日記\n本文に ドローン が出る', ['ドローン']);
assert.ok(m && m.hits === 1 && m.head === '2026-12-19 日記' && m.snippet.includes('ドローン'));
const fm = frontMatter('---\ncreated: 2018-06-02 15:37:00\ntags: [note, google-keep]\n---\n# 題名\n本文');
assert.strictEqual(fm.date, new Date(2018, 5, 2, 15, 37, 0).getTime());
assert.ok(fm.body.startsWith('# 題名'));
assert.strictEqual(frontMatter('---\ndate: 2020/1/5\n---\nx').date, new Date(2020, 0, 5).getTime());
assert.strictEqual(frontMatter('# 見出しだけ\ncreated: 2018-06-02').date, null); // 先頭が --- でなければ読まない
const fm2 = matchText('---\ncreated: 2018-06-02 15:37:00\ntags: [google-keep]\n---\n# 題名\n本文', ['google-keep']);
assert.ok(fm2 && fm2.head === '題名' && fm2.date); // タグだけに当たっても検索できる
(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kn-'));
  fs.mkdirSync(path.join(d, 'p1')); fs.mkdirSync(path.join(d, 'node_modules'));
  fs.writeFileSync(path.join(d, 'p1', 'a.md'), '# a\nneedle here');
  fs.writeFileSync(path.join(d, 'p1', 'b.html'), '<title>x</title><script>needle()</script><p>none</p>');
  fs.writeFileSync(path.join(d, 'p1', 'c.txt'), 'NEEDLE upper');
  fs.writeFileSync(path.join(d, 'p1', 'd.js'), 'needle');
  fs.writeFileSync(path.join(d, 'node_modules', 'e.md'), 'needle');
  fs.writeFileSync(path.join(d, 'p1', 'big.md'), 'needle ' + 'x'.repeat(600 * 1024));
  const r = await searchRoot(d, 'needle');
  assert.deepStrictEqual(r.results.map((x) => x.name).sort(), ['a.md', 'c.txt']); // html の script・.js・除外フォルダ・巨大ファイルは対象外
  assert.strictEqual((await searchRoot(d, '')).results.length, 0);
  assert.strictEqual((await searchRoot(d, 'needle', { maxResults: 1 })).results.length, 1);
  fs.writeFileSync(path.join(d, 'p1', 'old.md'), '---\ncreated: 2001-01-01 00:00:00\n---\nneedle old');
  fs.writeFileSync(path.join(d, 'p1', 'new.md'), '---\ncreated: 2030-01-01 00:00:00\n---\nneedle new');
  const r2 = await searchRoot(d, 'needle'); // 投稿日の新しい順(ファイルの更新日ではない)
  assert.strictEqual(r2.results[0].name, 'new.md'); assert.strictEqual(r2.results[r2.results.length - 1].name, 'old.md');
  fs.rmSync(d, { recursive: true });
  console.log('search ok');
})();
