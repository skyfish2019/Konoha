// node-pty の同梱バイナリ spawn-helper は実行権限なしで展開されるため、付け直す(無いと起動が posix_spawnp failed になる)。
const fs = require('fs');
const path = require('path');
const base = path.join(__dirname, '..', 'node_modules', 'node-pty', 'prebuilds');
for (const arch of ['darwin-arm64', 'darwin-x64']) {
  try { fs.chmodSync(path.join(base, arch, 'spawn-helper'), 0o755); } catch (err) { if (err.code !== 'ENOENT') throw err; }
}
