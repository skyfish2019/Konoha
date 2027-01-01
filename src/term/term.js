// 内蔵ターミナルの画面。セッションごとに xterm を1つ持ち、切り替えは表示の出し入れだけ(裏でも出力を受け続ける)。
const $ = (s) => document.querySelector(s);
const NAMES = { claude: 'Claude Code', codex: 'Codex' };
const dark = window.matchMedia('(prefers-color-scheme: dark)');
const { PRESETS, MIN_OPACITY, MIN_FONT, MAX_FONT, MIN_LINE, MAX_LINE, cleanLook, colors, rgba, isDark } = window.looks;
let look = cleanLook();
// xterm の背景は透明にして、色は画面全体の背景(不透明度込み)で1回だけ塗る。RGB は文字色の計算用に合わせておく。
function theme() {
  const { bg, fg } = colors(look, dark.matches);
  return { background: rgba(bg, 0), foreground: fg, cursor: fg, cursorAccent: bg, selectionBackground: rgba(fg, 0.3) };
}
let state = { target: null, tools: [], sessions: [] };
let shown = null; // 表示中のセッション id
let chosenTool = null; // 最後に選んだツール(フォルダを移っても同じ方を優先して出す)
let message = '';
const terms = new Map(); // id → { term, fit, el }

function screenFor(id) {
  let t = terms.get(id);
  if (t) return t;
  const el = document.createElement('div'); el.className = 'screen'; $('#screens').appendChild(el);
  const term = new Terminal({
    fontFamily: 'Menlo, "Hiragino Sans", monospace', fontSize: look.fontSize, lineHeight: look.lineHeight, scrollback: 5000, theme: theme(), allowTransparency: true, minimumContrastRatio: 3, // 濃い色の背景でも赤や青が沈まないようにする。
    // Option は文字入力に使う(JIS キーボードの Option+¥ = \)
    linkHandler: { activate: (_e, url) => window.term.link(url) },
  });
  const fit = new FitAddon.FitAddon(); term.loadAddon(fit); term.open(el);
  term.onData((d) => window.term.input(id, d));
  term.onResize(({ cols, rows }) => window.term.resize(id, cols, rows));
  // Shift+Enter は改行(Claude Code / Codex の入力欄)
  term.attachCustomKeyEventHandler((ev) => {
    if (ev.key !== 'Enter' || !ev.shiftKey || ev.isComposing) return true;
    if (ev.type === 'keydown') window.term.input(id, '\x1b\r');
    ev.preventDefault(); return false;
  });
  t = { term, fit, el }; terms.set(id, t);
  return t;
}

const sessionsHere = () => state.sessions.filter((s) => s.dir === state.target?.dir);

function render() {
  const live = new Set(state.sessions.map((s) => s.id));
  for (const [id, t] of terms) if (!live.has(id)) { t.term.dispose(); t.el.remove(); terms.delete(id); }
  const cur = state.sessions.find((s) => s.id === shown);
  $('#name').textContent = cur ? cur.name : state.target?.name || '';
  $('#name').title = cur ? cur.dir : state.target?.dir || '';

  $('#tools').replaceChildren(...state.tools.map((tool) => {
    const s = sessionsHere().find((x) => x.tool === tool);
    const b = document.createElement('button');
    b.textContent = NAMES[tool] + (s?.running ? ' ●' : '');
    b.className = cur && cur.dir === state.target?.dir && cur.tool === tool ? 'on' : '';
    b.disabled = !state.target;
    b.title = s?.running ? '実行中のセッションを表示' : `このフォルダで ${NAMES[tool]} を起動`;
    b.onclick = () => open(tool);
    return b;
  }));

  $('#others').replaceChildren(...state.sessions.filter((s) => s.running && s.dir !== state.target?.dir).map((s) => {
    const b = document.createElement('button');
    b.textContent = `${s.name}: ${NAMES[s.tool]} ●`; b.title = s.dir;
    b.className = s.id === shown ? 'on' : '';
    b.onclick = () => show(s.id);
    return b;
  }));

  $('#kill').disabled = !cur;
  $('#kill').textContent = cur && !cur.running ? '閉じる' : '終了';
  const empty = $('#empty');
  empty.hidden = !!cur && !message;
  empty.textContent = message || (!state.target ? '左でフォルダを選んでください。'
    : !state.tools.length ? 'Konoha メニューで「Claude Code を使う」か「Codex を使う」を有効にしてください。'
    : '上のボタンで、このフォルダの Claude Code / Codex を起動します。');
}

function show(id) {
  shown = id; message = '';
  for (const [k, t] of terms) t.el.classList.toggle('on', k === id);
  render();
  const t = terms.get(id);
  if (t) { fitShown(); t.term.focus(); }
}

async function open(tool) {
  chosenTool = tool;
  const r = await window.term.start(tool);
  if (!r) return;
  if (r.error) { message = r.error; shown = null; for (const t of terms.values()) t.el.classList.remove('on'); render(); return; }
  screenFor(r.id);
  window.term.resize(r.id, terms.get(r.id).term.cols, terms.get(r.id).term.rows);
  show(r.id);
}

function fitShown() {
  const t = terms.get(shown);
  if (t && $('#screens').clientHeight > 0 && $('#screens').clientWidth > 0) t.fit.fit();
}

window.term.onData(({ id, data }) => screenFor(id).term.write(data));
window.term.onExit(({ id, code }) => terms.get(id)?.term.write(`\r\n\x1b[2m[終了しました(コード ${code})。上のボタンで再起動できます]\x1b[0m\r\n`));
function setState(s) {
  const moved = s.picks !== state.picks; // 左で選んだ(同じフォルダの選び直しを含む)
  state = s;
  if (moved) { // 左で別のフォルダを選んだら、そのフォルダのセッションに切り替える(起動はしない)
    const here = sessionsHere();
    const next = here.find((x) => x.tool === chosenTool) || here[0];
    show(next ? next.id : null);
  } else if (shown !== null && !state.sessions.some((x) => x.id === shown)) show(sessionsHere()[0]?.id ?? null);
  else render();
}
// 左で選んだフォルダのセッションが実行中なら、クリックし直さなくても入力できるようにする。
window.term.onState((s) => {
  const moved = s.picks !== state.picks;
  setState(s);
  if (moved && state.sessions.find((x) => x.id === shown)?.running) window.term.focus();
});
// 開いたときの自動起動。このフォルダで実行中のものか、同じツールの終了済みのもの(エラー表示が残る)があれば、見せるだけにする。
function autoStart(tool) {
  if (!tool) return;
  const here = sessionsHere();
  const keep = here.filter((s) => s.running);
  if (!keep.length) keep.push(...here.filter((s) => s.tool === tool));
  if (!keep.length) open(tool);
  else if (!keep.some((s) => s.id === shown)) show(keep[0].id);
}
window.term.onAuto(autoStart);
$('#auto').onchange = (e) => window.term.setAuto(e.target.value);
window.term.ready().then((s) => { if (!s) return; look = cleanLook(s.look); $('#auto').value = s.auto; applyLook(); setState(s); autoStart(s.start); });

$('#hide').onclick = () => window.term.hide();
$('#kill').onclick = () => { if (shown !== null) window.term.close(shown); };
new ResizeObserver(fitShown).observe($('#screens'));
// ---- 色・不透明度・ぼかし・文字サイズ・行の高さ ----
function applyLook() {
  const { bg, fg } = colors(look, dark.matches), root = document.documentElement.style;
  root.setProperty('--bg', rgba(bg, look.opacity / 100)); root.setProperty('--fg', fg); root.setProperty('--solid', bg);
  root.colorScheme = isDark(bg) ? 'dark' : 'light';
  for (const t of terms.values()) { t.term.options.theme = theme(); t.term.options.fontSize = look.fontSize; t.term.options.lineHeight = look.lineHeight; }
  fitShown(); // 文字サイズや行の高さが変わると行数・桁数も変わる(裏のセッションは表示するときに合わせる)
  $('#line').value = look.lineHeight.toFixed(1); $('#tighter').disabled = look.lineHeight <= MIN_LINE; $('#looser').disabled = look.lineHeight >= MAX_LINE;
  $('#font').value = look.fontSize; $('#smaller').disabled = look.fontSize <= MIN_FONT; $('#bigger').disabled = look.fontSize >= MAX_FONT;
  $('#preset').value = look.preset; $('#bg').value = bg; $('#fg').value = fg;
  $('#opacity').value = look.opacity; $('#opv').textContent = look.opacity + '%';
  $('#blur').value = look.blur; $('#blurv').textContent = look.blur + '%'; $('#blur').disabled = look.opacity >= 100;
}
let saveTimer = null;
function changeLook(patch) {
  look = cleanLook({ ...look, ...patch }); applyLook();
  clearTimeout(saveTimer); saveTimer = setTimeout(() => window.term.look(look), 300); // ドラッグ中は書き込まない
}
$('#preset').replaceChildren(...Object.entries(PRESETS).map(([k, p]) => new Option(p.label, k)));
$('#opacity').min = MIN_OPACITY;
$('#smaller').onclick = () => changeLook({ fontSize: look.fontSize - 1 });
$('#bigger').onclick = () => changeLook({ fontSize: look.fontSize + 1 });
$('#tighter').onclick = () => changeLook({ lineHeight: look.lineHeight - 0.1 });
$('#looser').onclick = () => changeLook({ lineHeight: look.lineHeight + 0.1 });
$('#lookbtn').onclick = () => { $('#look').hidden = !$('#look').hidden; $('#lookbtn').classList.toggle('on', !$('#look').hidden); };
// 色を直接選んだら「自分で指定」にする(もう一方は今の色を引き継ぐ)
$('#preset').onchange = (e) => changeLook(e.target.value === 'custom' ? { preset: 'custom', ...colors(look, dark.matches) } : { preset: e.target.value });
$('#bg').oninput = (e) => changeLook({ preset: 'custom', fg: colors(look, dark.matches).fg, bg: e.target.value });
$('#fg').oninput = (e) => changeLook({ preset: 'custom', bg: colors(look, dark.matches).bg, fg: e.target.value });
$('#opacity').oninput = (e) => changeLook({ opacity: Number(e.target.value) });
$('#blur').oninput = (e) => changeLook({ blur: Number(e.target.value) });
dark.onchange = applyLook;
applyLook();

// 上端をドラッグして高さを変える(ポインタを捕まえるので、枠の外へ出ても追える)
const grip = $('#grip');
grip.onpointerdown = (ev) => {
  ev.preventDefault(); grip.setPointerCapture(ev.pointerId); grip.classList.add('on');
  const y0 = ev.screenY;
  window.term.dragStart();
  grip.onpointermove = (e) => window.term.drag(y0 - e.screenY);
  grip.onpointerup = grip.onlostpointercapture = () => { grip.onpointermove = null; grip.classList.remove('on'); window.term.dragEnd(); };
};
