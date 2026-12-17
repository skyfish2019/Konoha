const assert = require('assert');
const { execFileSync } = require('child_process');
const { shQuote, asQuote, terminalArgs } = require('./terminal');
const nasty = ["/Users/x/Dev/a b", "/Users/x/Dev/it's", '/Users/x/Dev/q"uote', '/Users/x/Dev/back\\slash', '/Users/x/Dev/日本語 $(rm -rf ~) `x` ;&|', "/Users/x/Dev/'; echo pwned; '"];
for (const p of nasty) {
  // シェル: クォートして printf で戻すと元のパスに戻る(コマンドとして解釈されない)
  assert.strictEqual(execFileSync('/bin/sh', ['-c', 'printf %s ' + shQuote(p)]).toString(), p);
  // AppleScript: 文字列リテラルとして評価すると元のパスに戻る(Terminal には触れない)
  assert.strictEqual(execFileSync('osascript', ['-e', 'return ' + asQuote(p)]).toString().replace(/\n$/, ''), p);
  assert.ok(terminalArgs(p).includes('end tell'));
}
for (const bad of ['relative/path', '/a\nb', '/a\0b', 5]) assert.throws(() => terminalArgs(bad));
console.log('terminal ok');
