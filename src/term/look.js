// ターミナルの見た目(色・不透明度・文字サイズ・行の高さ・ぼかし)。main(保存値の検査)と端末の画面で共用する。
(() => {
  // auto はシステムのライト / ダークに合わせる
  const PRESETS = {
    auto: { label: 'システムに合わせる' },
    light: { label: '白', bg: '#ffffff', fg: '#1d1d1f' },
    dark: { label: '黒', bg: '#1c1c1e', fg: '#f5f5f7' },
    momiji: { label: '紅葉(もみじ)', bg: '#7e0127', fg: '#fff9eb' },
    icho: { label: '銀杏(いちょう)', bg: '#f4ce46', fg: '#2b2204' },
    green: { label: '黒に緑', bg: '#000000', fg: '#5cf27a' },
    paper: { label: '生成り', bg: '#f6efdc', fg: '#3b3326' },
    custom: { label: '自分で指定' },
  };
  const MIN_OPACITY = 30;
  const MIN_FONT = 9, MAX_FONT = 24, DEF_FONT = 12;
  const MIN_LINE = 1, MAX_LINE = 2; // xterm は 1 未満を受け付けない
  const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
  function cleanLook(o) {
    const preset = o && Object.hasOwn(PRESETS, o.preset) ? o.preset : 'auto';
    const opacity = Number.isFinite(o?.opacity) ? Math.round(Math.min(100, Math.max(MIN_OPACITY, o.opacity))) : 100;
    const fontSize = Number.isFinite(o?.fontSize) ? Math.round(Math.min(MAX_FONT, Math.max(MIN_FONT, o.fontSize))) : DEF_FONT;
    const lineHeight = Number.isFinite(o?.lineHeight) ? Math.round(Math.min(MAX_LINE, Math.max(MIN_LINE, o.lineHeight)) * 10) / 10 : MIN_LINE;
    // ぼかしは 0〜100%。以前のオン/オフの保存値(true)は 12% にする
    const blur = o?.blur === true ? 12 : Number.isFinite(o?.blur) ? Math.round(Math.min(100, Math.max(0, o.blur))) : 0;
    return { preset, bg: hex(o?.bg, '#1c1c1e'), fg: hex(o?.fg, '#f5f5f7'), opacity, fontSize, lineHeight, blur };
  }
  function colors(look, systemDark) {
    if (look.preset === 'custom') return { bg: look.bg, fg: look.fg };
    const p = PRESETS[look.preset === 'auto' ? (systemDark ? 'dark' : 'light') : look.preset];
    return { bg: p.bg, fg: p.fg };
  }
  const rgba = (h, a) => `rgba(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',')},${a})`;
  const isDark = (h) => [1, 3, 5].reduce((s, i, n) => s + parseInt(h.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0) < 128;

  const api = { PRESETS, MIN_OPACITY, MIN_FONT, MAX_FONT, MIN_LINE, MAX_LINE, cleanLook, colors, rgba, isDark };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.looks = api;
})();
