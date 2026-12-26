// 初回起動で標準フォルダを作ったときだけ、サンプルを入れる。既にあるファイルは上書きしない。
const fs = require('fs');
const path = require('path');

function copyNew(from, to) { // asar の中からも読めるよう、fs.cpSync は使わない
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name), d = path.join(to, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyNew(s, d); }
    else if (e.isFile() && !fs.existsSync(d)) fs.writeFileSync(d, fs.readFileSync(s));
  }
}

// root が無ければ作ってサンプルを入れる。今回作ったときだけ true。
function initRoot(root, samples) {
  if (fs.existsSync(root)) return false;
  fs.mkdirSync(root, { recursive: true });
  copyNew(samples, root);
  return true;
}
module.exports = { initRoot };
