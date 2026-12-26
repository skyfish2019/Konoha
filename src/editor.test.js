const assert = require('assert');
const { winEditor } = require('./editor');
const env = { LOCALAPPDATA: 'C:\\L', ProgramFiles: 'C:\\P', SystemRoot: 'C:\\Windows' };
const code = 'C:\\L\\Programs\\Microsoft VS Code\\Code.exe';
assert.deepStrictEqual(winEditor(undefined, env, () => false), { app: 'C:\\Windows\\System32\\notepad.exe', chosen: false });
assert.deepStrictEqual(winEditor(undefined, env, (p) => p === code), { app: code, chosen: false });
assert.deepStrictEqual(winEditor('D:\\e\\my.exe', env, () => true), { app: 'D:\\e\\my.exe', chosen: true });
// .exe 以外・相対パス・名前だけの指定は使わない
for (const bad of ['D:\\e\\x.cmd', 'x.exe', 'Visual Studio Code']) assert.strictEqual(winEditor(bad, env, () => true).chosen, false);
console.log('editor ok');
