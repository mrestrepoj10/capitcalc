/* Pass 2 behaviour: sign-in states, the right-click context card, the expanded drawer. */
UCS[3].tree = row([0.34, 'findings'], [0.66, col([0.5, row([0.5, 'pid'], [0.5, 'dms'])], [0.5, 'register'])]);

/* ---------- sign-in gate, drawn by the app ---------- */
const GATE = { register: ['#49b3ae', 'iPIMS'], dms: ['#4a86b8', 'iPIMS'], cms: ['#49b3ae', 'iPIMS'], schedule: ['#4a5560', 'Primavera P6'], pid: ['#24303c', 'SmartPlant P&ID'], model: ['#3a4047', '3D viewer'], falkor: ['#0d1117', 'Falkor Surface'], ecl: ['#5a6570', 'ECL'] };
function gateHTML(id) {
  const [colour, product] = GATE[id] || ['#5a6570', PANELS[id].title];
  const person = PERSONAS[session[id]];
  const body = person
    ? `<h3>No access to ${PANELS[id].title}</h3><p>Your account has no role in JIC - Subsea Compression for this application.</p>
       <dl><dt>Signed in as</dt><dd>${person.name}</dd><dt>Role</dt><dd>${person.role}</dd><dt>Decided by</dt><dd>${product} access control</dd></dl>
       <span class="gate-btn">Request access</span><span class="gate-btn ghost" data-menu="who">Switch user</span>`
    : `<h3>Sign in to ${product}</h3><p>${PANELS[id].title} needs you to sign in. A ${product} window opens and closes when you are done.</p>
       <span class="gate-btn" data-signin="${id}">Sign in</span><small>${PANELS[id].host}.vercel.app keeps its own session. The workspace never sees your password.</small>`;
  return `<div class="gate" style="--gc:${colour}"><div class="gate-top">${ic('lock', 13)}<span>${PANELS[id].title}</span></div><div class="gate-body"><div class="gate-card">${body}</div></div></div>`;
}
function setSession(id, persona) {
  session[id] = persona;
  mountPanel(id);
  const el = panelEls[id];
  if (el && state.tag && !gated(id)) applyContext(id, state.tag, 31);
  state.log.unshift({ t: clock(), topic: 'auth.state', from: PANELS[id].host, tag: persona ? `${rightOf(id).toLowerCase()}` : 'signed-out', n: 1, to: [], auth: { id, persona } });
  state.msgs += 1;
  updateBar(); renderDrawer();
}

/* ---------- right-click context card ---------- */
function cardHTML(tag) {
  const r = REG[tag];
  const row = (k, v, extra = '') => `<div class="card-row"><span>${k}</span><span class="mono">${v}</span>${extra}</div>`;
  const ecl = DATA.ecl.find((e) => e.equipment_class === r.equipment_class);
  const crit = (ecl ? ecl.required_attributes.filter((a) => a.critical).map((a) => a.key) : Object.keys(r.attributes).slice(0, 4)).filter((k) => k in r.attributes);
  const po = DATA.pos.find((p) => p.subsystem.startsWith(r.subsystem.slice(0, 5)));
  return `
    <div class="card-h">
      <div class="card-id"><i></i>${r.tag}</div><div class="card-desc">${esc(r.description)} · ${esc(r.equipment_class_name)}</div>
      <div class="card-go"><button class="btn" data-card-go="${tag}">${ic('tag', 12)}Make context</button><button class="btn" data-card-panel="model">${ic('cube', 12)}Fly to in 3D</button><button class="btn" data-card-panel="pid">Show on P&amp;ID</button></div>
    </div>
    <div class="card-body">
      <div class="card-sec"><h4>Systems</h4>${row('System', esc(r.system))}${row('Sub-system', esc(r.subsystem))}${row('Parent', r.parent_tag || '—')}</div>
      <div class="card-sec"><h4>Aliases <span>relationship index</span></h4>${aliasesOf(r).map((a) => row(a.kind.replace('&', '&amp;'), esc(a.text), `<span class="prov ${a.prov}">${a.prov}${a.conf ? ' ' + a.conf : ''}</span>`)).join('')}</div>
      <div class="card-sec"><h4>Critical attributes <span>per ${esc((ecl?.ecl_version || 'ECL').split(' (')[0])} · Asset Register</span></h4>${crit.map((k) => { const a = attrLabel(k); const v = r.attributes[k]; return row(a.label, v == null ? '<span class="blank">blank in register</span>' : `${fmtVal(v)} ${a.unit}`); }).join('')}</div>
      <div class="card-sec"><h4>Vendor data <span>vendor feed 13 Dec 06:00</span></h4>${row('Vendor', esc(r.vendor))}${po ? row('Purchase order', po.po_number, `<span class="prov">${esc(po.stage)}</span>`) : ''}</div>
      <div class="card-sec"><h4>Documents by type <span>open in iPIMS DMS</span></h4>${Object.entries(r.documents).map(([k, n]) => `<button class="card-row" data-card-doc="${n}" data-card-tag="${tag}"><span>${DOC_TYPES[k]}</span><span class="mono">${n}</span><span class="open">${DOCS[n]?.revision || ''} ${ic('chev', 11)}</span></button>`).join('')}</div>
    </div>
    <div class="card-foot"><span>Right-click any tag or model object</span><span><kbd>esc</kbd></span></div>`;
}
function openCard(tag, x, y) {
  if (!REG[tag]) return;
  closeMenu();
  const m = document.createElement('div');
  m.className = 'pop menu card'; m.hidden = true; m.innerHTML = cardHTML(tag);
  document.body.append(m);
  const left = Math.min(innerWidth - m.offsetWidth - 8, x + 2), top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, y + 2));
  Object.assign(m.style, { left: left + 'px', top: top + 'px' });
  m.style.setProperty('--origin', `${x - left}px ${y - top}px`);
  m.getBoundingClientRect(); m.hidden = false;
  menuEl = m;
}
function showPanel(id) {
  if (panelEls[id]) return;
  const slot = ['dms', 'pid', 'register'].find((s) => panelEls[s] && s !== id) || Object.keys(panelEls).pop();
  swap(id === 'dms' ? (panelEls.pid ? 'pid' : slot) : slot, id);
}

/* ---------- drawer ---------- */
const SEED = ['model', 'pid', 'register', 'dms'].flatMap((id, i) => [
  { t: `22:30:5${i}.${118 + i * 97}`, topic: 'panel.ready', from: PANELS[id].host, tag: 'contract 1.2', n: 1, to: [], ready: id },
  { t: `22:30:5${i + 4}.${204 + i * 61}`, topic: 'auth.state', from: PANELS[id].host, tag: RIGHTS.engineer[id].toLowerCase(), n: 1, to: [], auth: { id, persona: 'engineer' } },
]).sort((a, b) => (a.t < b.t ? 1 : -1));
let drawerSel = 0;
function messages() { return [...state.log, ...SEED]; }
function envelope(m) {
  const r = REG[m.tag];
  const j = m.topic === 'context.select'
    ? { contract: '1.2', type: m.topic, id: `msg_${m.t.replace(/\D/g, '')}`, source: `https://${m.from}.vercel.app`, context: { tag: m.tag, globalId: r?.global_id ?? null, system: r?.system, subsystem: r?.subsystem, attribute: m.attr || null }, sentAt: `2026-12-13T${m.t}Z` }
    : m.topic === 'auth.state'
      ? { contract: '1.2', type: m.topic, id: `msg_${m.t.replace(/\D/g, '')}`, source: `https://${m.from}.vercel.app`, state: m.auth.persona ? 'signed-in' : 'signed-out', right: m.auth.persona ? RIGHTS[m.auth.persona][m.auth.id] : null, displayName: m.auth.persona ? PERSONAS[m.auth.persona].name : null, sentAt: `2026-12-13T${m.t}Z` }
      : { contract: '1.2', type: m.topic, id: `msg_${m.t.replace(/\D/g, '')}`, source: `https://${m.from}.vercel.app`, topics: ['context.select', 'context.clear', 'auth.state'], sentAt: `2026-12-13T${m.t}Z` };
  return JSON.stringify(j, null, 2).replace(/"([^"]+)":/g, '<span class="k">"$1"</span>:').replace(/: "(SCS-[^"]+|DN[^"]+)"/g, ': <span class="c">"$1"</span>').replace(/: "([^"]*)"/g, ': <span class="s">"$1"</span>');
}
function renderDrawer() {
  const body = $('.dbody'); if (!body) return;
  const ms = messages();
  drawerSel = Math.min(drawerSel, ms.length - 1);
  const m = ms[drawerSel];
  const lat = (x) => (x.to.length ? Math.max(...x.to.map((d) => d.lat || 0)) : null);
  $('.drows', body).innerHTML = ms.map((x, i) => `
    <button class="drow" aria-selected="${i === drawerSel}" data-msg="${i}"><span>${x.t}</span><span class="${x.to.some((d) => d.held) ? 'hold' : 'ok'}">${x.to.some((d) => d.held) ? '◐' : '✓'}</span><span class="tp">${x.topic}</span><span>${x.from} → ${x.topic === 'context.select' ? `${x.to.length} panels` : 'capitcalc'}</span><span class="sb">${esc(x.tag)}${x.attr ? ' · ' + x.attr : ''}</span><span class="ms num">${lat(x) != null ? lat(x) + ' ms' : ''}</span></button>`).join('');
  $('.ddetail', body).innerHTML = `
    <h5>${m.topic}<small>${m.t} · from https://${m.from}.vercel.app</small></h5>
    <pre>${envelope(m)}</pre>
    ${m.to.length ? `<div>${m.to.map((d) => `<div class="deliv"><span>→ https://${PANELS[d.id].host}.vercel.app <span style="color:var(--faint-foreground)">${PANELS[d.id].title}</span></span><span class="${d.held ? 'hold' : 'ok'}">${d.held ? 'held, panel not signed in' : 'ack'}</span><span class="num">${d.held ? '' : d.lat + ' ms'}</span></div>`).join('')}</div>` : ''}
    <div class="dnote">Payload shown in full. No message or URL carries a token.</div>`;
  const all = ms.filter((x) => x.topic === 'context.select').flatMap((x) => x.to.filter((d) => !d.held).map((d) => d.lat)).sort((a, b) => a - b);
  const q = (p) => (all.length ? all[Math.min(all.length - 1, Math.floor(p * all.length))] : 0);
  const max = Math.max(...all, 1);
  const ids = Object.keys(panelEls);
  const stCls = (id) => (!session[id] ? 'out' : rightOf(id) === 'Read-only' ? 'ro' : rightOf(id) === 'No access' ? 'none' : '');
  $('.dscore', body).innerHTML = `
    <div class="tile"><h6>Panels active</h6><div class="big num">${ids.length}<small>of ${Object.keys(PANELS).length} registered</small></div><p>${ids.filter((i) => PANELS[i].kind === 'live').length} live source, ${ids.filter((i) => PANELS[i].kind === 'derived').length} derived</p><p class="how">Counted from panel.ready messages</p></div>
    <div class="tile"><h6>Context contract</h6><div class="big">v1.2</div><p>${ids.length} of ${ids.length} panels on the current version</p><p class="how">Declared in each panel manifest</p></div>
    <div class="tile"><h6>Sync latency</h6><div class="big num">${q(0.5)}<small>ms p50</small></div><div class="hist">${all.slice(-24).map((v) => `<i class="${v >= q(0.95) && all.length > 4 ? 'p95' : ''}" style="height:${Math.round((v / max) * 100)}%"></i>`).join('') || '<i style="height:2px"></i>'}</div><p><span class="num">${q(0.95)}</span> ms p95 over <span class="num">${all.length}</span> deliveries</p><p class="how">Broadcast to acknowledgement</p></div>
    <div class="tile"><h6>Panel onboarding</h6><div class="big num">4:12<small>min</small></div><p>Sample panel, manifest added to first synced event</p><p class="how">Registry stopwatch, last run 13 Dec</p></div>
    <div class="tile" style="border-right:0"><h6>Sign-in, per application</h6>
      <table><tr><th style="width:30%">Panel</th><th style="width:34%">Origin</th><th style="width:20%">User</th><th>Right</th></tr>
      ${ids.map((id) => `<tr><td>${PANELS[id].title}</td><td class="mono">${PANELS[id].host}.vercel.app</td><td>${PANELS[id].host === 'capitcalc' ? '—' : session[id] ? PERSONAS[session[id]].name : '—'}</td><td><span class="st ${stCls(id)}"><i></i>${PANELS[id].host === 'capitcalc' ? 'Workspace' : session[id] ? rightOf(id) : 'Signed out'}</span></td></tr>`).join('')}</table>
      <p class="how">Reported by each app. <span class="num">0</span> tokens in <span class="num">${state.msgs}</span> payloads and URLs inspected</p></div>`;
}
function toggleDrawer(tab) {
  const d = $('.drawer'), body = $('.dbody');
  const open = !d.classList.contains('open') || (tab && body.dataset.tab !== tab);
  const was = d.classList.contains('open');
  if (tab) body.dataset.tab = tab;
  d.classList.toggle('open', open);
  $$('.dtabs button').forEach((b) => b.setAttribute('aria-selected', open && b.dataset.tab === body.dataset.tab));
  renderDrawer();
  if (was === open) return;
  layout({ animate: true });
  if (still()) return;
  d.getAnimations().forEach((a) => a.cancel());
  const h = body.offsetHeight || 320;
  d.animate({ transform: open ? [`translateY(${h}px)`, 'none'] : ['none', 'none'] }, { duration: 320, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' });
}

/* ---------- clicks ---------- */
function p2Click(e, t, panel) {
  const who = t.closest('[data-menu="who"]');
  if (who && panel) {
    e.stopPropagation();
    const id = panel.dataset.panel, p = PERSONAS[session[id]];
    openMenu(who, `
      <div class="info"><b>${p ? `${p.name}, ${rightOf(id).toLowerCase()}` : 'Signed out'}</b>${PANELS[id].title} holds this session at ${PANELS[id].host}.vercel.app. The workspace shows the state the app reports and nothing else.</div><hr>
      <div class="menu-label">Sign in as (opens the app's own window)</div>
      ${Object.entries(PERSONAS).map(([k, v]) => `<button class="mi" data-v="${k}" aria-current="${session[id] === k}"><span class="av">${v.av}</span>${v.name}<span class="role">${v.role}</span><span class="sub">${RIGHTS[k][id]}</span></button>`).join('')}
      <hr><button class="mi" data-v="">Sign out of ${PANELS[id].title}</button>`, (v) => setSession(id, v || null), 'top right');
    return true;
  }
  const signin = t.closest('[data-signin]');
  if (signin) { setSession(signin.dataset.signin, 'engineer'); return true; }
  const trust = t.closest('[data-menu="trust"]');
  if (trust && panel) {
    e.stopPropagation();
    const p = PANELS[panel.dataset.panel];
    openMenu(trust, `<div class="info"><b>Derived view</b>Built by the workspace from source data. It never replaces a source panel. ${p.trust[1].replace(' · synced', '')}, refreshed ${p.trust[2]}.</div><hr><div class="menu-label">Run log</div><div class="runlog"><b>02:00:00</b> read ${esc(DATA.run.source_versions['Asset register'])} of the register<br><b>02:00:03</b> read DMS ${esc(DATA.run.source_versions.DMS)}<br><b>02:00:07</b> applied ${Object.keys(DATA.rules).length} rules, ${DATA.defects.length} findings<br><b>02:00:07</b> ${esc(DATA.run.refresh.split(';')[0])}</div><hr><button class="mi" data-v="r">${ic('refresh', 13)}Refresh now<span class="sub">about 7 s</span></button>`, () => {});
    return true;
  }
  const om = t.closest('[data-om]');
  if (om && panel) {
    const tag = state.tag, blank = $('.om-p.blank input', panel);
    if (om.dataset.om === 'submit' && blank?.value.trim()) { state.pending[tag] = { [blank.closest('.om-p').dataset.attr]: blank.value.trim() }; applyContext('register', tag, null); }
    if (om.dataset.om === 'approve') { Object.assign(REG[tag].attributes, Object.fromEntries(Object.entries(state.pending[tag]).map(([k, v]) => [k, +v]))); delete state.pending[tag]; applyContext('register', tag, null); }
    return true;
  }
  const tab = t.closest('.dtabs [data-tab]');
  if (tab) { toggleDrawer(tab.dataset.tab); return true; }
  if (t.closest('.dbar > .icon-btn') || (t.closest('.dbar') && !t.closest('button'))) { toggleDrawer(); return true; }
  const msg = t.closest('[data-msg]');
  if (msg) { drawerSel = +msg.dataset.msg; renderDrawer(); return true; }
  const go = t.closest('[data-card-go]');
  if (go) { closeMenu(); broadcast(go.dataset.cardGo, 'bar'); return true; }
  const cp = t.closest('[data-card-panel]');
  if (cp) { const tag = $('[data-card-go]', cp.closest('.card')).dataset.cardGo; closeMenu(); showPanel(cp.dataset.cardPanel); broadcast(tag, 'bar'); return true; }
  const cd = t.closest('[data-card-doc]');
  if (cd) {
    closeMenu(); showPanel('dms');
    if (state.tag !== cd.dataset.cardTag) broadcast(cd.dataset.cardTag, 'bar');
    setTimeout(() => { const el = panelEls.dms; if (!el || gated('dms')) return; syncDms($('.frame', el), state.tag, cd.dataset.cardDoc); $$(`[data-tag="${state.tag}"]`, el).forEach((n) => n.classList.add('is-ctx')); }, still() ? 0 : 160);
    return true;
  }
  const link = t.closest('[data-act="link"]');
  if (link) { link.classList.add('done'); setTimeout(() => link.classList.remove('done'), 1400); return true; }
  return false;
}
addEventListener('contextmenu', (e) => {
  const el = e.target.closest('[data-tag]');
  if (!el || !REG[el.dataset.tag]) return;
  e.preventDefault();
  openCard(el.dataset.tag, e.clientX, e.clientY);
});

function p2Boot(q) {
  $('.drawer').insertAdjacentHTML('beforeend', `
    <div class="dbody" data-tab="log">
      <div class="dlog"><div class="dlist"><div class="dfilter"><span class="chip on">All topics</span><span class="chip">context.select</span><span class="chip">auth.state</span><span class="chip">panel.ready</span><span class="grow"></span><span class="livedot" style="display:flex;gap:5px;align-items:center;color:var(--muted-foreground)"><i style="width:6px;height:6px;border-radius:50%;background:var(--ok)"></i>Following live</span></div><div class="drows"></div></div><div class="ddetail"></div></div>
      <div class="dscore"></div>
    </div>`);
  (q.get('who') || '').split(',').filter(Boolean).forEach((pair) => { const [id, persona] = pair.split(':'); session[id] = persona === 'out' ? null : persona; });
  Object.keys(panelEls).forEach(mountPanel);
  renderDrawer();
  if (q.get('drawer')) { document.documentElement.dataset.input = 'key'; toggleDrawer(q.get('drawer')); }
  if (q.get('card')) setTimeout(() => { const [tag, x, y] = q.get('card').split(','); openCard(tag, +x, +y); }, 300);
}
