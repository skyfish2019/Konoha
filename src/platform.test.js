const assert = require('assert');
const { dirOf, baseName, resolveRel, isNoise, isMod, runMark } = require('./platform');

// Windows(ドライブ)
const md = 'C:\\Users\\u\\Konoha\\tes\\docs\\a.md';
assert.strictEqual(dirOf(md), 'C:\\Users\\u\\Konoha\\tes\\docs');
assert.strictEqual(dirOf('C:\\Users\\u\\Konoha\\tes/index.html'), 'C:\\Users\\u\\Konoha\\tes'); // 混在
assert.strictEqual(baseName(md), 'a.md');
assert.strictEqual(resolveRel(dirOf(md), 'x.png'), 'C:\\Users\\u\\Konoha\\tes\\docs\\x.png');
assert.strictEqual(resolveRel(dirOf(md), '../img/y%20z.png'), 'C:\\Users\\u\\Konoha\\tes\\img\\y z.png');
assert.strictEqual(resolveRel('C:\\K\\日本語 #1', 'あ.md'), 'C:\\K\\日本語 #1\\あ.md');
assert.strictEqual(resolveRel(dirOf(md), '..%5C..%5Cother%5Ca.png'), 'C:\\Users\\u\\Konoha\\other\\a.png');
// Windows(UNC)
assert.strictEqual(resolveRel('\\\\srv\\share\\Konoha\\tes', 'a.png'), '\\\\srv\\share\\Konoha\\tes\\a.png');
// Mac は今までどおり(\ はファイル名の一部)
assert.strictEqual(dirOf('/Users/u/Konoha/a\\b.md'), '/Users/u/Konoha');
assert.strictEqual(baseName('/Users/u/Konoha/a\\b.md'), 'a\\b.md');
assert.strictEqual(resolveRel('/Users/u/Konoha/tes', '../x.png'), '/Users/u/Konoha/x.png');
assert.strictEqual(resolveRel('/Users/u/Konoha/a\\b', 'x.png'), '/Users/u/Konoha/a\\b/x.png');

assert.ok(isNoise('tes\\.git\\index') && isNoise('tes/node_modules/a') && !isNoise('tes\\.github\\a'));
assert.ok(isMod(true, true, false) && !isMod(true, false, true));
assert.ok(isMod(false, false, true) && !isMod(false, true, false));
const runs = [{ dir: '/d/a', tool: 'claude' }, { dir: '/d/a', tool: 'codex' }, { dir: '/d/b/sub', tool: 'claude' }];
assert.deepStrictEqual(runMark('/d/a', runs), { here: ['claude', 'codex'], inside: [] });
assert.deepStrictEqual(runMark('/d/b', runs), { here: [], inside: ['claude'] });
assert.deepStrictEqual(runMark('/d/b/su', runs), { here: [], inside: [] }); // 名前の前方一致は数えない
console.log('platform ok');
