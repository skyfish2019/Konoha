const assert = require('assert');
const { execFileSync } = require('child_process');
const { enabledTools, shQuote, asQuote, terminalArgs, winLaunch } = require('./terminal');
const nasty = ["/Users/x/Dev/a b", "/Users/x/Dev/it's", '/Users/x/Dev/q"uote', '/Users/x/Dev/back\\slash', '/Users/x/Dev/日本語 $(rm -rf ~) `x` ;&|', "/Users/x/Dev/'; echo pwned; '"];
for (const p of nasty) {
  if (process.platform === 'darwin') { // /bin/sh と osascript を使う確認は Mac だけ
    // シェル: クォートして printf で戻すと元のパスに戻る(コマンドとして解釈されない)
    assert.strictEqual(execFileSync('/bin/sh', ['-c', 'printf %s ' + shQuote(p)]).toString(), p);
    // AppleScript: 文字列リテラルとして評価すると元のパスに戻る(Terminal には触れない)
    assert.strictEqual(execFileSync('osascript', ['-e', 'return ' + asQuote(p)]).toString().replace(/\n$/, ''), p);
  }
  for (const t of ['claude', 'codex']) assert.ok(terminalArgs(p, t).join('\n').includes('&& ' + t));
}
for (const bad of ['relative/path', '/a\nb', '/a\0b', 5]) assert.throws(() => terminalArgs(bad));
assert.throws(() => terminalArgs('/a', 'rm -rf ~'));

// Windows: フォルダ名はコマンド行に現れない
const dir = 'C:\\K\\a & calc ^ %PATH%';
const w = winLaunch(dir, 'codex', { SystemRoot: 'C:\\Windows' });
assert.strictEqual(w.options.cwd, dir);
assert.ok(!w.args.join(' ').includes('calc') && w.args.join(' ').includes('/k codex'));
assert.strictEqual(w.options.env.NoDefaultCurrentDirectoryInExePath, '1');
assert.throws(() => winLaunch(dir, 'calc'));
for (const bad of ['\\\\srv\\share\\p', '/a', 'rel', 'C:\\a\nb']) assert.throws(() => winLaunch(bad, 'claude'));
// 使う/使わないの設定。指定がなければ両方 ON、false にしたものだけ外れる
assert.deepStrictEqual(enabledTools(undefined), ['claude', 'codex']);
assert.deepStrictEqual(enabledTools({ codex: false }), ['claude']);
assert.deepStrictEqual(enabledTools({ claude: false, codex: false }), []);
console.log('terminal ok');
