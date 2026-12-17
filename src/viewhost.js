// プロジェクトごとの konoha:// ホスト名(決定的ハッシュ)。レンダラと main で共用する。
// HTML 表示枠は「自分のプロジェクトのホスト」からしか読み込めない。
function hostFor(name) {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  for (const b of new TextEncoder().encode(String(name))) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0; h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  return 'p' + h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}
if (typeof module !== 'undefined' && module.exports) module.exports = { hostFor }; else window.hostFor = hostFor;
