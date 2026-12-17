const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { faviconFor, findHref } = require('./favicon');
assert.strictEqual(findHref('<link rel="shortcut icon" href="a.png">'), 'a.png');
const t = fs.mkdtempSync(path.join(os.tmpdir(), 'fav-'));
fs.writeFileSync(path.join(t, 'index.html'), '<link rel="icon" href="i.png">');
fs.writeFileSync(path.join(t, 'i.png'), 'x');
assert.ok(faviconFor(t).startsWith('data:image/png;base64,'));
fs.writeFileSync(path.join(t, 'index.html'), '<link rel="icon" href="../../etc/passwd.png">');
assert.strictEqual(faviconFor(t), null);
fs.writeFileSync(path.join(t, 'index.html'), '<link rel="icon" href="https://x.example/a.png">');
assert.strictEqual(faviconFor(t), null);
// シンボリックリンクで外へ出る favicon は拒否
const outside = path.join(os.tmpdir(), 'fav-outside.png'); fs.writeFileSync(outside, 'secret');
fs.writeFileSync(path.join(t, 'index.html'), '<link rel="icon" href="evil.png">');
fs.symlinkSync(outside, path.join(t, 'evil.png'));
assert.strictEqual(faviconFor(t), null);
fs.rmSync(outside); fs.rmSync(t, { recursive: true }); console.log('favicon ok');
