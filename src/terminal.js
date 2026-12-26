// 外部のターミナルで、指定フォルダを開いて claude / codex を起動するための組み立て。
// 起動できるコマンドは固定の2つだけ(呼び出し元の文字列はコマンドにしない)。
const TOOLS = ['claude', 'codex'];
// 右クリックメニューに出すツール。settings.json の "agents": { "codex": false } のように、false にしたものだけ隠す(既定は両方 ON)。
const enabledTools = (agents) => TOOLS.filter((t) => agents?.[t] !== false);
const checkTool = (tool) => { if (!TOOLS.includes(tool)) throw new Error('bad tool'); };

// macOS: Terminal.app 用の AppleScript。パスはシェル用・AppleScript 用に二重にエスケープする(注入対策)。
const shQuote = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
const asQuote = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

function terminalArgs(dir, tool = 'claude') {
  checkTool(tool);
  if (typeof dir !== 'string' || !dir.startsWith('/') || /[\0\r\n]/.test(dir)) throw new Error('bad path');
  const cmd = 'cd ' + shQuote(dir) + ' && ' + tool;
  return ['-e', 'tell application "Terminal"', '-e', 'activate', '-e', 'do script ' + asQuote(cmd), '-e', 'end tell'];
}

// Windows: 新しいコンソール窓を開く。フォルダはコマンド行に入れず cwd で渡す(注入対策)。
// NoDefaultCurrentDirectoryInExePath: 開いたフォルダに置かれた claude.cmd / codex.exe などを実行しないため。
// UNC(\\server\share)は cmd が作業フォルダにできず別の場所で起動してしまうので、受け付けない。
function winLaunch(dir, tool, env = process.env) {
  checkTool(tool);
  if (typeof dir !== 'string' || !/^[A-Za-z]:\\/.test(dir) || /[\0\r\n]/.test(dir)) throw new Error('bad path');
  const cmd = (env.SystemRoot || 'C:\\Windows') + '\\System32\\cmd.exe';
  return {
    file: cmd,
    args: ['/d', '/s', '/c', `"start "Konoha" "${cmd}" /d /k ${tool}"`],
    options: { cwd: dir, env: { ...env, NoDefaultCurrentDirectoryInExePath: '1' }, windowsVerbatimArguments: true, windowsHide: true },
  };
}

module.exports = { TOOLS, enabledTools, shQuote, asQuote, terminalArgs, winLaunch };
