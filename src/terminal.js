// 外部の Terminal.app で、指定フォルダに cd して claude を起動するための AppleScript を組み立てる。
// パスはシェル用・AppleScript 用に二重にエスケープする(注入対策)。
const shQuote = (s) => "'" + s.replace(/'/g, "'\\''") + "'";
const asQuote = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';

function terminalArgs(dir) {
  if (typeof dir !== 'string' || !dir.startsWith('/') || /[\0\r\n]/.test(dir)) throw new Error('bad path');
  const cmd = 'cd ' + shQuote(dir) + ' && claude';
  return ['-e', 'tell application "Terminal"', '-e', 'activate', '-e', 'do script ' + asQuote(cmd), '-e', 'end tell'];
}

module.exports = { shQuote, asQuote, terminalArgs };
