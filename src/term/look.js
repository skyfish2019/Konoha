// ターミナルの見た目(色と不透明度)。main(保存値の検査)と端末の画面で共用する。
(() => {
  // auto はシステムのライト / ダークに合わせる
  const PRESETS = {
    auto: { label: 'システムに合わせる' },
    dark: { label: 'ダーク', bg: '#1c1c1e', fg: '#f5f5f7' },
    light: { label: 'ライト', bg: '#ffffff', fg: '#1d1d1f' },
    navy: { label: '紺', bg: '#0f1b33', fg: '#dbe7ff' },
    green: { label: '黒に緑', bg: '#000000', fg: '#5cf27a' },
    paper: { label: '生成り', bg: '#f6efdc', fg: '#3b3326' },
    custom: { label: '自分で指定' },
  };
  const MIN_OPACITY = 30;
  const hex = (v, d) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d);
  function cleanLook(o) {
    const preset = o && Object.hasOwn(PRESETS, o.preset) ? o.preset : 'auto';
    const opacity = Number.isFinite(o?.opacity) ? Math.round(Math.min(100, Math.max(MIN_OPACITY, o.opacity))) : 100;
    return { preset, bg: hex(o?.bg, '#1c1c1e'), fg: hex(o?.fg, '#f5f5f7'), opacity };
  }
  function colors(look, systemDark) {
    if (look.preset === 'custom') return { bg: look.bg, fg: look.fg };
    const p = PRESETS[look.preset === 'auto' ? (systemDark ? 'dark' : 'light') : look.preset];
    return { bg: p.bg, fg: p.fg };
  }
  const rgba = (h, a) => `rgba(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(',')},${a})`;
  const isDark = (h) => [1, 3, 5].reduce((s, i, n) => s + parseInt(h.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0) < 128;

  const api = { PRESETS, MIN_OPACITY, cleanLook, colors, rgba, isDark };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.looks = api;
})();
