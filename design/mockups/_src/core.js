/* Shell behaviour: layout presets, the tag command bar, and the sync travel. */
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.77, 0, 0.175, 1)';
const viaKey = () => document.documentElement.dataset.input === 'key';
const still = () => reduceMotion.matches || viaKey();
addEventListener('keydown', () => (document.documentElement.dataset.input = 'key'), true);
addEventListener('pointerdown', () => (document.documentElement.dataset.input = 'pointer'), true);

const row = (...kids) => ({ dir: 'row', kids: kids.map(([size, node]) => ({ size, node })) });
const col = (...kids) => ({ dir: 'col', kids: kids.map(([size, node]) => ({ size, node })) });
const UCS = [
  { id: 'uc0', n: '0', name: 'Core', long: 'Connected project data', tree: col([0.52, row([0.56, 'model'], [0.44, 'pid'])], [0.48, row([0.56, 'register'], [0.44, 'dms'])]) },
  { id: 'uc1', n: '1', name: 'Completions', long: 'Systems completion and commissioning', tree: col([0.54, row([0.5, 'model'], [0.5, 'cms'])], [0.46, row([0.6, 'schedule'], [0.4, 'dms'])]) },
  { id: 'uc2', n: '2', name: '4D', long: 'Critical path visualisation', tree: col([0.58, row([0.64, 'model'], [0.36, 'register'])], [0.42, 'schedule']) },
  { id: 'uc3', n: '3', name: 'Validation', long: 'Engineering data validation', tree: row([0.36, 'findings'], [0.64, col([0.52, row([0.5, 'pid'], [0.5, 'dms'])], [0.48, 'register'])]) },
  { id: 'uc4', n: '4', name: 'Materials', long: 'Tag and material status tracking', tree: col([0.54, row([0.5, 'model'], [0.5, 'tracking'])], [0.46, row([0.5, 'register'], [0.5, 'schedule'])]) },
];
const CFG = { a: { gap: 1, pad: 0 }, b: { gap: 8, pad: 8 }, c: { gap: 1, pad: 0 } }[DIRECTION];

const state = { uc: UCS[0], tag: null, attr: null, pills: [], focus: 'dms', msgs: 141, log: [], lat: [], pending: {} };
const panelEls = {};

/* ---------- layout ---------- */
function leaves(node, out = []) {
  if (typeof node === 'string') out.push(node); else node.kids.forEach((k) => leaves(k.node, out));
  return out;
}
function place(node, x, y, w, h, rects, splits) {
  if (typeof node === 'string') { rects[node] = { x, y, w, h }; return; }
  const horiz = node.dir === 'row';
  const total = (horiz ? w : h) - CFG.gap * (node.kids.length - 1);
  const sum = node.kids.reduce((s, k) => s + k.size, 0);
  let at = horiz ? x : y;
  node.kids.forEach((k, i) => {
    const len = Math.round((total * k.size) / sum);
    place(k.node, horiz ? at : x, horiz ? y : at, horiz ? len : w, horiz ? h : len, rects, splits);
    at += len;
    if (i < node.kids.length - 1) {
      splits.push(horiz ? { v: true, x: at, y, len: h, node, i, span: total } : { v: false, x, y: at, len: w, node, i, span: total });
      at += CFG.gap;
    }
  });
}
function ucGlyph(tree) {
  const rects = {};
  const g = CFG.gap; CFG.gap = 1.5;
  place(tree, 0, 0, 18, 13, rects, []);
  CFG.gap = g;
  return `<svg width="18" height="13" viewBox="0 0 18 13">${Object.values(rects).map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="1"/>`).join('')}</svg>`;
}

function panelHTML(id) {
  const p = PANELS[id];
  const trust = p.kind === 'live'
    ? '<span class="trust live" title="This panel is the source application itself"><i></i><b>Live</b><span class="long">source</span></span>'
    : `<span class="trust derived" title="Built by the workspace from source data"><i></i><b>${p.trust[0]}</b><span class="long">${p.trust[1]}</span><span class="age">${p.trust[2]}</span></span>`;
  const person = PERSONAS[session[id]], right = rightOf(id);
  const who = p.host === 'capitcalc'
    ? '<span class="who"><span class="name">Workspace panel</span></span>'
    : !person
      ? '<button class="who out" data-menu="who"><span class="av">?</span><span class="right">Signed out</span></button>'
      : `<button class="who${right === 'Read-only' ? ' ro' : right === 'No access' ? ' none' : ''}" data-menu="who" title="Signed in to ${p.title} as ${person.name}, ${person.role}"><span class="av">${person.av}</span><span class="name">${person.name}</span><span class="right">${right}</span></button>`;
  return `
    <header class="phead">
      <button class="ptitle" data-menu="swap">${p.title}${ic('chev', 12)}</button>
      ${p.kind === 'live' ? trust : trust.replace('<span class="trust derived"', '<button data-menu="trust" class="trust derived"').replace(/<\/span>$/, '</button>')}
      <span class="pctx" title="Context this panel is on, and the time from broadcast to its acknowledgement"><i></i><span class="tagtxt">no context</span><span class="lat"></span></span>
      <span class="grow"></span>
      ${who}
      <button class="icon-btn" title="Maximise">${ic('max')}</button>
      <button class="icon-btn" title="More">${ic('more')}</button>
      <div class="sync-line"></div>
    </header>
    <div class="frame"></div><div class="ring"></div>`;
}
function ensurePanel(id) {
  if (panelEls[id]) return panelEls[id];
  const el = document.createElement('section');
  el.className = 'panel';
  el.dataset.panel = id;
  $('.stage').append(el);
  panelEls[id] = el;
  mountPanel(id);
  return el;
}
const gated = (id) => !session[id] || rightOf(id) === 'No access';
function mountPanel(id) {
  const el = panelEls[id]; if (!el) return;
  el.innerHTML = panelHTML(id);
  if (gated(id) && typeof gateHTML === 'function') $('.frame', el).innerHTML = gateHTML(id); else PANELS[id].render($('.frame', el));
  applyContext(id, state.tag, null);
}
function layout({ animate = false } = {}) {
  const stage = $('.stage');
  const W = stage.clientWidth - CFG.pad * 2, H = stage.clientHeight - CFG.pad * 2;
  const rects = {}, splits = [];
  place(state.uc.tree, CFG.pad, CFG.pad, W, H, rects, splits);
  const before = {};
  for (const [id, el] of Object.entries(panelEls)) before[id] = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
  const move = animate && !still();

  for (const [id, el] of Object.entries(panelEls)) {
    if (rects[id]) continue;
    delete panelEls[id];
    el.style.zIndex = 0;
    el.getAnimations().forEach((a) => a.cancel());
    if (animate && !viaKey()) el.animate({ opacity: [1, 0] }, { duration: 120, easing: EASE_OUT }).finished.then(() => el.remove()); else el.remove();
  }
  Object.entries(rects).forEach(([id, r], n) => {
    const fresh = !panelEls[id];
    const el = ensurePanel(id);
    Object.assign(el.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', zIndex: 1 });
    if (!animate || viaKey()) return;
    el.getAnimations().forEach((a) => a.cancel());
    if (fresh) {
      el.animate(move ? { opacity: [0, 1], transform: ['scale(0.985)', 'none'] } : { opacity: [0, 1] }, { duration: move ? 220 : 150, delay: move ? 70 : 0, easing: EASE_OUT, fill: 'backwards' });
    } else if (move) {
      const b = before[id];
      el.animate({ transform: [`translate(${b.x - r.x}px, ${b.y - r.y}px) scale(${b.w / r.w}, ${b.h / r.h})`, 'none'] }, { duration: 280, easing: EASE_IN_OUT });
      $('.frame', el).animate({ opacity: [1, 0.35, 1] }, { duration: 280, easing: 'ease' });
    }
  });

  $$('.split', stage).forEach((s) => s.remove());
  splits.forEach((s) => {
    const el = document.createElement('div');
    el.className = 'split ' + (s.v ? 'v' : 'h');
    Object.assign(el.style, s.v ? { left: s.x + CFG.gap / 2 - 0.5 + 'px', top: s.y + 'px', height: s.len + 'px' } : { top: s.y + CFG.gap / 2 - 0.5 + 'px', left: s.x + 'px', width: s.len + 'px' });
    el.innerHTML = '<i class="seam"></i>';
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId); el.classList.add('drag');
      const a = s.node.kids[s.i], b = s.node.kids[s.i + 1];
      const start = s.v ? e.clientX : e.clientY, a0 = a.size, b0 = b.size, unit = (a0 + b0) / ((a0 + b0) / s.node.kids.reduce((t, k) => t + k.size, 0) * s.span);
      const onMove = (ev) => {
        const d = ((s.v ? ev.clientX : ev.clientY) - start) * unit;
        const min = (a0 + b0) * 0.18;
        a.size = Math.max(min, Math.min(a0 + b0 - min, a0 + d)); b.size = a0 + b0 - a.size;
        relayoutLive();
      };
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', () => { el.removeEventListener('pointermove', onMove); layout(); }, { once: true });
    });
    stage.append(el);
  });
}
function relayoutLive() {
  const stage = $('.stage');
  const rects = {}, splits = [];
  place(state.uc.tree, CFG.pad, CFG.pad, stage.clientWidth - CFG.pad * 2, stage.clientHeight - CFG.pad * 2, rects, splits);
  Object.entries(rects).forEach(([id, r]) => Object.assign(panelEls[id].style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' }));
  $$('.split', stage).forEach((el, i) => { const s = splits[i]; if (!s) return; if (s.v) el.style.left = s.x + CFG.gap / 2 - 0.5 + 'px'; else el.style.top = s.y + CFG.gap / 2 - 0.5 + 'px'; });
}

function setUC(id, origin) {
  const uc = UCS.find((u) => u.id === id);
  if (!uc || uc === state.uc) return;
  state.uc = uc;
  markUC();
  layout({ animate: true });
  updateBar();
}
function markUC() {
  const wrap = $('.uc'); if (!wrap) return;
  const item = $(`.uc > .uc-list [data-uc="${state.uc.id}"]`), act = $('.uc-active');
  const a = act.getBoundingClientRect(), r = item.getBoundingClientRect();
  act.style.clipPath = `inset(${r.top - a.top}px ${a.right - r.right}px ${a.bottom - r.bottom}px ${r.left - a.left}px round 4px)`;
  $$('.uc-item').forEach((b) => b.setAttribute('aria-pressed', b.dataset.uc === state.uc.id));
  const t = $('.uc-long'); if (t) t.textContent = state.uc.long;
}

/* ---------- context and the sync travel ---------- */
function applyContext(id, tag, lat) {
  const el = panelEls[id]; if (!el) return;
  const chip = $('.pctx', el), hold = gated(id);
  chip.classList.toggle('on', !!tag && !hold);
  chip.classList.toggle('wait', !!tag && hold);
  $('.tagtxt', chip).textContent = tag || 'no context';
  $('.lat', chip).textContent = !tag ? '' : hold ? 'held' : lat != null ? `${lat} ms` : '';
  if (hold) return;
  PANELS[id].sync($('.frame', el), tag);
  $$('.is-ctx', el).forEach((n) => { if (!n.dataset.tags) n.classList.remove('is-ctx'); });
  if (!tag) return;
  $$(`[data-tag="${tag}"]`, el).forEach((n) => { if (!n.dataset.attrKey || !state.attr || n.dataset.attrKey === state.attr) n.classList.add('is-ctx'); });
  if (state.attr) $$(`[data-attr="${state.attr}"]`, el).forEach((n) => n.classList.add('is-ctx', 'ctxmark'));
  const first = $('.fd-r.is-ctx', el);
  if (first) { const box = first.parentElement; const top = first.offsetTop - box.offsetTop; if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 60) box.scrollTop = Math.max(0, top - 110); }
}
const centre = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
let pending = [];
function broadcast(tag, origin = 'bar', opts = {}) {
  pending.forEach(clearTimeout); pending = [];
  state.tag = tag; state.attr = opts.attr || null;
  renderPills();
  if (typeof renderSide === 'function') renderSide();
  const from = centre((panelEls[origin] || $('.cmd')).getBoundingClientRect());
  const order = Object.keys(panelEls)
    .map((id) => { const c = centre(panelEls[id].getBoundingClientRect()); return { id, c, d: id === origin ? 0 : Math.hypot(c.x - from.x, c.y - from.y) }; })
    .sort((a, b) => a.d - b.d);
  const steps = origin === 'bar' ? [30, 70, 100, 122, 138] : [0, 45, 80, 105, 122];
  const quiet = reduceMotion.matches || opts.silent;
  state.lat = [];
  order.forEach((t, i) => {
    const delay = quiet ? 0 : steps[Math.min(i, steps.length - 1)];
    const lat = t.id === origin || gated(t.id) ? 0 : 17 + Math.round(t.d / 55) + ((t.id.charCodeAt(0) * 7) % 9);
    if (t.id !== origin && !gated(t.id)) state.lat.push(lat);
    t.lat = lat;
    const run = () => {
      applyContext(t.id, tag, t.id === origin ? null : lat);
      if (t.id === origin) $('.lat', panelEls[t.id]).textContent = 'origin';
      if (quiet || gated(t.id)) return;
      const line = $('.sync-line', panelEls[t.id]);
      line.getAnimations().forEach((a) => a.cancel());
      const fromLeft = from.x <= t.c.x + 1;
      line.style.transformOrigin = fromLeft ? '0 50%' : '100% 50%';
      line.animate([{ opacity: 1, transform: 'scaleX(0)' }, { opacity: 1, transform: 'scaleX(1)', offset: 0.55 }, { opacity: 0, transform: 'scaleX(1)' }], { duration: 300, easing: EASE_OUT });
      travel?.(t, from, i);
    };
    if (delay) pending.push(setTimeout(run, delay)); else run();
  });
  if (!quiet) seams?.(from);
  state.msgs += order.length + 1;
  state.log.unshift({ t: clock(), topic: 'context.select', from: origin === 'bar' ? 'capitcalc' : PANELS[origin].host, tag, attr: state.attr, n: order.length, to: order.filter((t) => t.id !== origin).map((t) => ({ id: t.id, lat: t.lat, held: gated(t.id) })) });
  if (typeof renderDrawer === 'function') renderDrawer();
  updateBar();
}
let tick = 0;
const clock = () => { tick += 1; const ms = (22 * 3600 + 31 * 60 + 4) * 1e3 + tick * 7313; const d = new Date(ms); return d.toISOString().slice(11, 23); };
/* Direction hooks. */
let travel = null, seams = null;
if (DIRECTION === 'a' || DIRECTION === 'c') {
  seams = (from) => {
    $$('.split').forEach((s) => {
      const r = s.getBoundingClientRect(), c = centre(r), seam = $('.seam', s), v = s.classList.contains('v');
      const near = v ? Math.max(0, Math.min(1, (from.y - r.top) / r.height)) : Math.max(0, Math.min(1, (from.x - r.left) / r.width));
      seam.style.transformOrigin = v ? `50% ${near * 100}%` : `${near * 100}% 50%`;
      seam.getAnimations().forEach((a) => a.cancel());
      const axis = v ? 'scaleY' : 'scaleX';
      seam.animate([{ opacity: 0.9, transform: `${axis}(0)` }, { opacity: 0.9, transform: `${axis}(1)`, offset: 0.6 }, { opacity: 0, transform: `${axis}(1)` }], { duration: 260, delay: Math.min(40, Math.hypot(c.x - from.x, c.y - from.y) / 30), easing: EASE_OUT, fill: 'backwards' });
    });
  };
}
if (DIRECTION === 'b') {
  travel = (t) => {
    const ring = $('.ring', panelEls[t.id]);
    ring.getAnimations().forEach((a) => a.cancel());
    ring.animate([{ opacity: 0 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 300, easing: EASE_OUT });
  };
}

/* ---------- command bar ---------- */
const ALIAS_KIND = { vendor_tag: 'Vendor tag', pid_tag: 'P&ID tag', legacy_tag: 'Legacy tag', completions_tag: 'Completions tag' };
const aliasesOf = (r) => (r.aliases || []).map((a) => ({ text: a.alias.toUpperCase(), kind: ALIAS_KIND[a.type] || a.type, src: a.source, prov: a.provenance === 'given' ? 'provided' : 'inferred', conf: a.provenance === 'given' ? null : a.confidence, method: a.method }));
const INDEX = DATA.register.map((r) => ({ tag: r.tag, desc: r.description, sub: r.subsystem, aliases: aliasesOf(r) }));
function search(raw) {
  const q = raw.trim().toUpperCase();
  if (!q) return { q, kind: 'empty', hits: [] };
  const exact = INDEX.find((e) => e.tag === q);
  if (exact) return { q, kind: 'one', hits: [{ e: exact }] };
  const alias = INDEX.flatMap((e) => e.aliases.filter((a) => a.text === q).map((a) => ({ e, alias: a })));
  if (alias.length === 1) return { q, kind: 'one', hits: alias };
  const hits = INDEX.flatMap((e) => {
    if (e.tag.includes(q)) return [{ e }];
    const a = e.aliases.find((x) => x.text.includes(q));
    if (a) return [{ e, alias: a }];
    return e.desc.toUpperCase().includes(q) ? [{ e, desc: true }] : [];
  });
  return { q, kind: hits.length ? 'many' : 'none', hits };
}
let sel = 0, result = { kind: 'empty', hits: [] };
function renderPills() {
  const active = state.pills.find((p) => p.tag === state.tag);
  if (state.tag && !active) state.pills.push({ tag: state.tag, fresh: true });
  state.pills = state.pills.slice(-(DIRECTION === 'c' ? 4 : 3));
  $('.pills').innerHTML = state.pills.map((p, i) => `
    <span class="pill${p.tag && p.tag === state.tag ? ' on' : ''}${p.tag ? '' : ' miss'}${p.fresh ? ' enter' : ''}" data-i="${i}">
      <span class="k">${p.tag ? 'tag' : 'no match'}</span>
      ${p.alias ? `<span class="chain">${esc(p.alias.text)}</span><span class="arrow">→</span>` : ''}
      <button class="v" data-pick="${i}" title="${p.tag ? 'Make this the shared context' : 'Not in the backbone. Nothing was broadcast.'}">${esc(p.tag || p.text)}</button>
      <button class="x" data-drop="${i}" aria-label="Remove">${ic('x', 10)}</button>
    </span>`).join('');
  state.pills.forEach((p) => delete p.fresh);
}
function renderPop() {
  const pop = $('.cmd-pop'), input = $('.cmd input'), mirror = $('.cmd-mirror');
  const v = input.value;
  result = search(v);
  mirror.innerHTML = result.kind === 'one' ? `<mark>${esc(v)}</mark>` : result.kind === 'many' ? `<mark class="many">${esc(v)}</mark>` : esc(v);
  pop.hidden = result.kind === 'empty' || document.activeElement !== input;
  if (pop.hidden) return;
  sel = Math.min(sel, Math.max(0, result.hits.length - 1));
  const n = Object.keys(panelEls).length;
  const hi = (t) => { const i = t.indexOf(result.q); return i < 0 ? esc(t) : `${esc(t.slice(0, i))}<em>${esc(result.q)}</em>${esc(t.slice(i + result.q.length))}`; };
  const rows = result.hits.slice(0, 7).map((h, i) => `
    <button class="opt" role="option" aria-selected="${i === sel}" data-hit="${i}">
      <span class="t">${hi(h.e.tag)}</span>
      <span class="d">${h.alias ? `<span class="via mono">${hi(h.alias.text)}</span> → ${h.alias.kind.toLowerCase()}, ${esc(h.alias.src)}` : esc(h.e.desc)}</span>
      <span class="m">${h.alias ? `<span class="prov ${h.alias.prov}">${h.alias.prov}${h.alias.conf ? ' ' + h.alias.conf : ''}</span>` : `<span>${esc(h.e.sub)}</span>`}</span>
    </button>`).join('');
  const head = result.kind === 'one'
    ? `<div class="pop-head">${result.hits[0].alias ? `<b>Alias resolved.</b> ${esc(result.hits[0].alias.kind)} of one tag.` : '<b>Exact tag.</b>'}</div>`
    : result.kind === 'many'
      ? `<div class="pop-head"><b>${result.hits.length} matches</b> for “${esc(v.trim())}”. Pick one.<span class="hold"><i></i>Nothing broadcast yet</span></div>`
      : `<div class="pop-head"><b>No tag, alias or document matches.</b><span class="hold"><i></i>Nothing will be broadcast</span></div>`;
  const foot = result.kind === 'none'
    ? '<div class="pop-foot"><span><kbd>↵</kbd> keep as an unmatched pill</span><span><kbd>esc</kbd> clear</span></div>'
    : `<div class="pop-foot"><span><kbd>↵</kbd> broadcast to ${n} panels</span><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>esc</kbd> close</span></div>`;
  pop.innerHTML = head + rows + foot;
}
function commit(i = sel) {
  const input = $('.cmd input');
  const h = result.hits[i];
  if (result.kind === 'none') {
    state.pills.push({ text: input.value.trim().toUpperCase(), fresh: true });
    input.value = ''; renderPills(); renderPop();
    return;
  }
  if (!h) return;
  state.pills = state.pills.filter((p) => p.tag !== h.e.tag);
  state.pills.push({ tag: h.e.tag, alias: h.alias && h.alias.text === result.q ? h.alias : null, fresh: true });
  input.value = ''; renderPop();
  broadcast(h.e.tag, 'bar');
}

/* ---------- menus ---------- */
let menuEl = null;
function closeMenu() { if (menuEl) { const m = menuEl; menuEl = null; m.hidden = true; setTimeout(() => m.remove(), 120); } }
function openMenu(anchor, html, onPick, origin = 'top left') {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'pop menu'; m.hidden = true; m.innerHTML = html;
  m.style.setProperty('--origin', origin);
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4) + 'px';
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, origin.includes('right') ? r.right - m.offsetWidth : r.left)) + 'px';
  m.getBoundingClientRect(); m.hidden = false;
  m.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) { closeMenu(); onPick(b.dataset.v); } });
  menuEl = m;
}
function panelList(slot) {
  const visible = new Set(Object.keys(panelEls));
  const item = (id) => `<button class="mi" data-v="${id}" aria-disabled="${visible.has(id)}"><i class="dot${PANELS[id].kind === 'derived' ? ' d' : ''}"></i>${PANELS[id].title}<span class="sub">${visible.has(id) ? 'visible' : PANELS[id].host}</span></button>`;
  const ids = Object.keys(PANELS);
  return `<div class="menu-label">${slot ? `Replace ${PANELS[slot].title} with` : 'Panels in this workspace'}</div>${ids.filter((i) => PANELS[i].kind === 'live').map(item).join('')}<hr>${ids.filter((i) => PANELS[i].kind === 'derived').map(item).join('')}`;
}
function swap(slot, id) {
  const walk = (node) => node.kids.forEach((k) => { if (k.node === slot) k.node = id; else if (typeof k.node !== 'string') walk(k.node); });
  walk(state.uc.tree);
  state.focus = id;
  layout({ animate: true });
  updateBar();
}

/* ---------- drawer bar ---------- */
function updateBar() {
  const n = Object.keys(panelEls).length;
  const lat = [...state.lat].sort((a, b) => a - b);
  const q = (p) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] : null);
  $('.s-panels').textContent = n;
  $('.s-msgs').textContent = state.msgs;
  $('.s-p50').textContent = q(0.5) ?? '–';
  $('.s-p95').textContent = q(0.95) ?? '–';
  const m = state.log[0];
  $('.dbar .last').innerHTML = m ? `<span class="topic">${m.topic}</span> ${m.from} → ${m.n} panels <span class="tg">${m.tag}</span> acked in ${Math.max(...state.lat, 0)} ms` : 'Waiting for the first context message';
  const c = $('.panels-count'); if (c) c.textContent = `${n}/${Object.keys(PANELS).length}`;
}

/* ---------- boot ---------- */
function shellHTML() {
  const ucItems = UCS.map((u) => `<button class="uc-item pressable" data-uc="${u.id}" title="${u.long}  (${+u.n + 1})">${ucGlyph(u.tree)}<span class="n">UC${u.n}</span><span class="l">${u.name}</span></button>`).join('');
  return `
  <div class="shell">
    <header class="top">
      <div class="brand"><span class="brand-mark"><i></i><i></i><i></i><i></i></span><span class="brand-name">capitcalc</span></div>
      <nav class="uc" aria-label="Use case"><div class="uc-list">${ucItems}</div><div class="uc-active" aria-hidden="true"><div class="uc-list">${ucItems}</div></div></nav>
      <div class="cmdwrap">
        <div class="cmd"><span class="cmd-glyph">${ic('tag', 15)}</span><div class="pills"></div>
          <div class="cmd-field"><div class="cmd-mirror"></div><input placeholder="Tag, alias or document" spellcheck="false" autocomplete="off" aria-label="Tag command bar"></div>
          <span class="cmd-hint"><kbd>/</kbd></span></div>
        <div class="pop cmd-pop" role="listbox" hidden></div>
      </div>
      <div class="actions">
        <button class="btn" data-act="link" title="Copy a token-free link to this layout and context">${ic('link', 13)}<span class="bl">Context link</span></button>
        <button class="btn" data-act="panels">${ic('grid', 13)}<span class="bl">Panels</span><span class="count panels-count"></span></button>
      </div>
    </header>
    <aside class="side"></aside>
    <main class="stage"></main>
    <footer class="drawer"><div class="dbar">
      <span class="dtitle">${ic('log', 14)}Messages</span>
      <span class="livedot"><i></i>Live</span><span class="sep"></span>
      <span class="stat"><b class="s-panels"></b> panels</span>
      <span class="stat">contract <b>v1.2</b></span>
      <span class="stat"><b class="s-msgs"></b> messages</span>
      <span class="stat">p50 <b class="s-p50"></b> ms</span>
      <span class="stat">p95 <b class="s-p95"></b> ms</span><span class="sep"></span>
      <span class="last"></span>
      <span class="dtabs"><button data-tab="log">Message log</button><button data-tab="score">Scorecard</button></span>
      <button class="icon-btn" title="Expand">${ic('up')}</button>
    </div></footer>
  </div>`;
}
function boot() {
  $('#app').innerHTML = shellHTML();
  if (typeof renderSide === 'function') renderSide();
  layout();
  markUC();
  const input = $('.cmd input');
  input.addEventListener('input', () => { sel = 0; renderPop(); });
  input.addEventListener('focus', renderPop);
  input.addEventListener('blur', () => setTimeout(renderPop, 120));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(result.hits.length - 1, sel + 1); renderPop(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); renderPop(); e.preventDefault(); }
    else if (e.key === 'Enter' || (e.key === ' ' && result.kind === 'one')) { commit(); e.preventDefault(); }
    else if (e.key === 'Escape') { input.value = ''; renderPop(); input.blur(); }
    else if (e.key === 'Backspace' && !input.value && state.pills.length) { state.pills.pop(); renderPills(); }
    e.stopPropagation();
  });
  $('.cmd').addEventListener('mousedown', (e) => { if (!e.target.closest('button, input')) { e.preventDefault(); input.focus(); } });
  $('.cmd-pop').addEventListener('mousedown', (e) => { const o = e.target.closest('[data-hit]'); if (o) { e.preventDefault(); commit(+o.dataset.hit); } });

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (menuEl && !t.closest('.menu')) closeMenu();
    const pick = t.closest('[data-pick]'), drop = t.closest('[data-drop]');
    if (drop) { const p = state.pills.splice(+drop.dataset.drop, 1)[0]; if (p.tag === state.tag) { state.tag = null; Object.keys(panelEls).forEach((id) => applyContext(id, null)); if (typeof renderSide === 'function') renderSide(); } renderPills(); return; }
    if (pick) { const p = state.pills[+pick.dataset.pick]; if (p.tag) broadcast(p.tag, 'bar'); return; }
    const uc = t.closest('[data-uc]'); if (uc) return setUC(uc.dataset.uc);
    const panel = t.closest('.panel');
    if (panel) state.focus = panel.dataset.panel;
    if (typeof p2Click === 'function' && p2Click(e, t, panel)) return;
    const title = t.closest('[data-menu="swap"]');
    if (title) { e.stopPropagation(); return openMenu(title, panelList(panel.dataset.panel), (id) => swap(panel.dataset.panel, id)); }
    const act = t.closest('[data-act]');
    if (act?.dataset.act === 'panels') { e.stopPropagation(); return openMenu(act, panelList(null), (id) => swap(panelEls[state.focus] ? state.focus : Object.keys(panelEls).pop(), id), 'top right'); }
    const doc = t.closest('[data-doc]');
    if (doc && panel) { syncDms($('.frame', panel), state.tag, doc.dataset.doc); $$('.is-ctx', panel).forEach((n) => n.classList.remove('is-ctx')); $$(`[data-tag="${state.tag}"]`, panel).forEach((n) => n.classList.add('is-ctx')); return; }
    const tagEl = t.closest('[data-tag]');
    if (tagEl && panel && !t.closest('input')) broadcast(tagEl.dataset.tag, panel.dataset.panel, { attr: tagEl.dataset.attrKey });
  });
  addEventListener('keydown', (e) => {
    if (e.target.closest('input')) return;
    if (e.key === '/') { e.preventDefault(); input.focus(); }
    else if (/^[1-5]$/.test(e.key)) setUC(UCS[e.key - 1].id);
    else if (e.key === 'Escape') closeMenu();
  });
  let raf; addEventListener('resize', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { layout(); markUC(); }); });
  updateBar();
  const start = new URLSearchParams(location.search);
  if (start.get('uc')) { document.documentElement.dataset.input = 'key'; setUC(start.get('uc')); }
  if (typeof p2Boot === 'function') p2Boot(start);
  if (start.get('tag') !== '') { document.documentElement.dataset.input = 'key'; broadcast(start.get('tag') || 'SCS-P-2101A', 'bar', { attr: start.get('attr'), silent: true }); }
  if (start.get('q')) { input.value = start.get('q'); input.focus(); renderPop(); }
  document.documentElement.dataset.input = 'pointer';
  document.fonts?.ready.then(() => { markUC(); });
}
