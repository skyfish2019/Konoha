const assert = require('assert');
const { spawnSpec, clampHeight } = require('./termhost');

const dir = "/Users/x/Dev/'; echo pwned; ' $(rm -rf ~)";
const s = spawnSpec(dir, 'codex', { SHELL: '/bin/zsh', CLAUDECODE: '1' });
assert.strictEqual(s.options.cwd, dir);
assert.deepStrictEqual(s.args, ['-ilc', 'cd -- "$KONOHA_DIR" && codex']); // フォルダ名はコマンドに現れない
assert.strictEqual(s.options.env.KONOHA_DIR, dir);
assert.strictEqual(s.options.env.LANG, 'ja_JP.UTF-8');
assert.strictEqual(s.options.env.CLAUDECODE, undefined);
assert.strictEqual(spawnSpec('/a', 'claude', { LANG: 'en_US.UTF-8' }).options.env.LANG, 'en_US.UTF-8');
assert.throws(() => spawnSpec('/a', 'rm -rf ~'));
assert.throws(() => spawnSpec('rel', 'claude'));
assert.deepStrictEqual([clampHeight(10), clampHeight(400), clampHeight(1e9), clampHeight('x')], [120, 400, 2000, 300]);
const { cleanLook, colors, rgba, isDark } = require('./term/look');
assert.deepStrictEqual(cleanLook(), { preset: 'auto', bg: '#1c1c1e', fg: '#f5f5f7', opacity: 100, fontSize: 12, lineHeight: 1, blur: 0 });
assert.deepStrictEqual(cleanLook({ preset: '__proto__', bg: 'red;}', opacity: 1 }), { preset: 'auto', bg: '#1c1c1e', fg: '#f5f5f7', opacity: 30, fontSize: 12, lineHeight: 1, blur: 0 });
assert.deepStrictEqual([true, 'yes', 12.4, 999].map((blur) => cleanLook({ blur }).blur), [12, 0, 12, 100]);
const { toRadius } = require('./winblur');
assert.deepStrictEqual([0, 12, 100, -5].map(toRadius), [0, 8, 64, 0]);
assert.deepStrictEqual([0.5, 1.2000000000000002, 9].map((lineHeight) => cleanLook({ lineHeight }).lineHeight), [1, 1.2, 2]);
assert.deepStrictEqual([1, 18, 99].map((fontSize) => cleanLook({ fontSize }).fontSize), [9, 18, 24]);
assert.deepStrictEqual(colors(cleanLook(), false), { bg: '#ffffff', fg: '#1d1d1f' });
assert.deepStrictEqual(colors(cleanLook({ preset: 'custom', bg: '#102030', fg: '#ABCDEF' }), false), { bg: '#102030', fg: '#abcdef' });
assert.strictEqual(rgba('#102030', 0.5), 'rgba(16,32,48,0.5)');
assert.ok(isDark('#000000') && !isDark('#ffffff'));
assert.deepStrictEqual(colors(cleanLook({ preset: 'momiji' }), true), { bg: '#7e0127', fg: '#fff9eb' });
assert.deepStrictEqual(colors(cleanLook({ preset: 'icho' }), true), { bg: '#f4ce46', fg: '#2b2204' });
assert.strictEqual(cleanLook({ preset: 'navy' }).preset, 'auto'); // 廃止した配色の保存値
const { cleanAuto } = require('./termhost');
assert.deepStrictEqual([undefined, 'codex', 'off', 'rm -rf ~'].map(cleanAuto), ['claude', 'codex', 'off', 'claude']);
console.log('termhost ok');
