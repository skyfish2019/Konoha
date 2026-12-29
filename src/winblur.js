// ウィンドウの後ろをぼかす(macOS)。ターミナル.app のように強さを変えるため、CoreGraphics の非公開関数を使う。
// 非公開なので、将来の macOS で使えなくなる可能性がある。失敗してもぼかしが効かないだけで、他は動く。
const MAX_RADIUS = 64;
const toRadius = (percent) => Math.round((Math.min(100, Math.max(0, percent || 0)) / 100) * MAX_RADIUS);

let api = null; // null = 未読込、false = 使えない
function load() {
  if (api !== null) return api;
  try {
    const koffi = require('koffi');
    const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
    api = { conn: cg.func('int CGSDefaultConnectionForThread()'), set: cg.func('int CGSSetWindowBackgroundBlurRadius(int cid, int wid, int radius)') };
  } catch (err) { console.error('window blur unavailable:', err.message); api = false; }
  return api;
}

function setWindowBlur(win, radius) {
  const a = load(); if (!a) return false;
  try {
    const id = Number(win.getMediaSourceId().split(':')[1]); // "window:<CGWindowID>:0"
    return Number.isInteger(id) && a.set(a.conn(), id, radius) === 0;
  } catch (err) { console.error('window blur failed:', err.message); return false; }
}

module.exports = { MAX_RADIUS, toRadius, setWindowBlur };
