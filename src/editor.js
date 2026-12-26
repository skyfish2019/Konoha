// 「エディタで開く」に使うアプリを探す(Windows 用)。実行するのは .exe だけで、シェルは通さない。
const path = require('path').win32;

const CANDIDATES = [
  ['LOCALAPPDATA', 'Programs\\Microsoft VS Code\\Code.exe'],
  ['ProgramFiles', 'Microsoft VS Code\\Code.exe'],
  ['LOCALAPPDATA', 'Programs\\cursor\\Cursor.exe'],
  ['ProgramFiles', 'Sublime Text\\sublime_text.exe'],
  ['ProgramFiles', 'Notepad++\\notepad++.exe'],
  ['ProgramFiles(x86)', 'Notepad++\\notepad++.exe'],
];
const isExe = (p) => typeof p === 'string' && path.isAbsolute(p) && /\.exe$/i.test(p);

// want: 設定の "editor"(メニューで選んだ .exe のフルパス)。無ければ候補 → メモ帳。
function winEditor(want, env, exists) {
  if (isExe(want) && exists(want)) return { app: want, chosen: true };
  for (const [k, rel] of CANDIDATES) {
    const p = env[k] && path.join(env[k], rel);
    if (p && exists(p)) return { app: p, chosen: false };
  }
  return { app: path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'notepad.exe'), chosen: false };
}

// エディタは切り離して起動する。子プロセスのままだと、Konoha の終了で一緒に閉じて未保存の内容が失われる。
function openDetached(spawn, exe, file, onError) {
  const c = spawn(exe, [file], { detached: true, stdio: 'ignore' });
  c.on('error', onError);
  c.unref();
}

module.exports = { winEditor, isExe, openDetached };
