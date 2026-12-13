/* Panel stand-ins. Each one renders the body of a framed source app (or a derived
   panel) and reacts to the shared context through sync(tag). */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const REG = Object.fromEntries(DATA.register.map((r) => [r.tag, r]));
const DS = Object.fromEntries(DATA.datasheets.map((d) => [d.tag, d]));
const DOCS = Object.fromEntries(DATA.documents.map((d) => [d.number, d]));
const PIDTAG = Object.fromEntries(DATA.pid.map((p) => [p.tag, p]));
const DOC_TYPES = { Datasheet: 'Datasheet', PID: 'P&ID', GADrawing: 'General arrangement', VendorManual: 'Vendor manual' };
const UNITS = { barg: 'barg', c: '°C', t: 't', kw: 'kW', m3h: 'm³/h', m: 'm', kv: 'kV', mva: 'MVA', rpm: 'rpm', dn: 'DN', m3: 'm³', msm3d: 'MSm³/d' };

function attrLabel(key) {
  const parts = key.split('_');
  const unit = UNITS[parts[parts.length - 1]];
  const words = (unit ? parts.slice(0, -1) : parts).join(' ');
  return { label: words[0].toUpperCase() + words.slice(1), unit: unit || '' };
}
const fmtVal = (v) => (v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(1)) : String(v));
const fmtDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]}-${y.slice(2)}`;
};
const required = (r) => new Set((DATA.ecl.find((e) => e.equipment_class === r.equipment_class)?.required_attributes || []).map((a) => a.key));

const ICON = {
  search: '<circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/>',
  chev: '<path d="m4 6 4 4 4-4"/>',
  up: '<path d="m4 10 4-4 4 4"/>',
  max: '<path d="M6 3H3v3M10 3h3v3M6 13H3v-3M10 13h3v-3"/>',
  more: '<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>',
  link: '<path d="M6.5 9.5a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.8.8M9.5 6.5a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.8-.8"/>',
  x: '<path d="m4 4 8 8M12 4l-8 8"/>',
  grid: '<rect x="2.5" y="2.5" width="4.5" height="4.5"/><rect x="9" y="2.5" width="4.5" height="4.5"/><rect x="2.5" y="9" width="4.5" height="4.5"/><rect x="9" y="9" width="4.5" height="4.5"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.5M13 3v2.5h-2.5"/>',
  log: '<path d="M3 4h10M3 8h10M3 12h6"/>',
  tag: '<path d="M2.5 8.2V3.5a1 1 0 0 1 1-1h4.7l5.3 5.3-5.7 5.7z"/><circle cx="5.5" cy="5.5" r=".8" fill="currentColor"/>',
  cube: '<path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5z"/><path d="M2.5 5 8 8.2 13.5 5M8 8.2v6"/>',
  filter: '<path d="M2.5 3.5h11L9.5 8.5v4l-3 1v-5z"/>',
  home: '<path d="M2.5 7.5 8 3l5.5 4.5V13h-4V9.5h-3V13h-4z"/>',
  bell: '<path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3zM6.5 14h3"/>',
  doc: '<path d="M4 2h5.5L12 4.5V14H4z"/><path d="M9.5 2v2.5H12"/>',
  play: '<path d="M5 3.5v9l7-4.5z"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5" rx="1"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
};
const ic = (name, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

const NO_MODEL = new Set((new URLSearchParams(location.search).get('nomodel') || '').split(',').filter(Boolean));
const noModel = (tag) => !!REG[tag] && (REG[tag].model_status === 'no_model_object' || !REG[tag].global_id || NO_MODEL.has(tag));
const moduleOf = (tag) => DATA.register.find((x) => x.equipment_class === 'module' && x.subsystem === REG[tag]?.subsystem && x.tag !== tag)?.tag;
/* Where a tag sits on the reference render (fraction of the image). */
function modelSpot(tag) {
  const r = REG[tag];
  const parent = r?.parent_tag || moduleOf(tag) || tag;
  if (parent.endsWith('2100A')) return { x: 0.604, y: 0.676, r: 0.03, s: 1.6 };
  if (parent.endsWith('2100B')) return { x: 0.668, y: 0.708, r: 0.03, s: 1.6 };
  if (tag.includes('1101B') || parent.includes('1100B')) return { x: 0.405, y: 0.52, r: 0.06, s: 1.35 };
  return null;
}

/* ---------- 3D viewer ---------- */
function renderModel(el) {
  el.innerHTML = `
    <div class="aps">
      <div class="cam">
        <img src="${RENDER}" alt="" draggable="false">
        <svg class="halo" viewBox="0 0 1440 810" preserveAspectRatio="none">
          <defs><radialGradient id="dim"><stop offset="0.55" stop-color="#101418" stop-opacity="0"/><stop offset="1" stop-color="#101418" stop-opacity="0.5"/></radialGradient></defs>
          <g class="sel"></g>
        </svg>
        <button class="hot" data-tag="SCS-P-2101A" style="left:57.4%;top:62.6%;width:6%;height:10%" aria-label="SCS-P-2101A"></button>
        <button class="hot" data-tag="SCS-P-2101B" style="left:63.8%;top:65.6%;width:6%;height:10.4%" aria-label="SCS-P-2101B"></button>
        <button class="hot" data-tag="SCS-K-1101B" style="left:34%;top:36%;width:12%;height:28%" aria-label="SCS-K-1101B"></button>
      </div>
      <div class="banner" hidden><i></i><span></span></div>
      <div class="aps-flag" hidden><span class="t mono"></span><span class="g mono"></span></div>
      <div class="aps-cube"><svg width="54" height="54" viewBox="0 0 54 54"><path d="M27 6 46 16v21L27 48 8 37V16z" fill="#f4f5f6" stroke="#9aa1a8"/><path d="M8 16 27 26l19-10M27 26v22" fill="none" stroke="#9aa1a8"/><text x="17" y="37" font-size="7" fill="#59616a" transform="skewY(27) translate(0 -9)">FRONT</text><text x="26" y="20" font-size="6.5" fill="#59616a" text-anchor="middle">TOP</text></svg></div>
      <div class="aps-tools">${['cube', 'search', 'grid', 'filter', 'max', 'more'].map((i) => `<span>${ic(i, 15)}</span>`).join('<i></i>')}</div>
      <div class="aps-tree">${ic('log', 13)} Model browser</div>
    </div>`;
}
function syncModel(el, tag) {
  const cam = $('.cam', el);
  const spot = tag && modelSpot(tag);
  const flag = $('.aps-flag', el);
  const banner = $('.banner', el);
  const r = REG[tag];
  const noObject = tag && noModel(tag);
  banner.hidden = !noObject;
  if (noObject) $('span', banner).innerHTML = `<b class="mono">${esc(tag)}</b> has no model object. Showing ${r?.parent_tag ? 'its parent' : 'its sub-system module'} <b class="mono">${esc(r?.parent_tag || moduleOf(tag) || '')}</b>.`;
  if (!spot) {
    cam.style.transform = 'translate(-50%,-50%)';
    $('.sel', el).innerHTML = '';
    flag.hidden = true;
    return;
  }
  cam.style.transform = `translate(-50%,-50%) scale(${spot.s}) translate(${(0.5 - spot.x) * 100}%, ${(0.5 - spot.y) * 100}%)`;
  const cx = spot.x * 1440, cy = spot.y * 810, rx = spot.r * 1440, ry = rx * 1.25;
  const x0 = cx - rx, y0 = cy - ry, w = rx * 2, h = ry * 2, k = 9;
  const corners = `M${x0} ${y0 + k}V${y0}H${x0 + k}M${x0 + w - k} ${y0}H${x0 + w}V${y0 + k}M${x0 + w} ${y0 + h - k}V${y0 + h}H${x0 + w - k}M${x0 + k} ${y0 + h}H${x0}V${y0 + h - k}`;
  $('.sel', el).innerHTML = `
    <path d="M-720 -405H2160V1215H-720Z M${x0} ${y0}V${y0 + h}H${x0 + w}V${y0}Z" fill="#14181c" fill-opacity="0.22" fill-rule="evenodd"/>
    <rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#ff4fb8" fill-opacity="0.16" stroke="#ff4fb8" stroke-width="1.5" vector-effect="non-scaling-stroke"/>
    <path d="${corners}" fill="none" stroke="#fff" stroke-width="2.5" vector-effect="non-scaling-stroke"/>`;
  flag.hidden = false;
  $('.t', flag).textContent = tag;
  $('.t', flag).textContent = noObject ? (r?.parent_tag || moduleOf(tag)) : tag;
  $('.g', flag).textContent = noObject ? `shown for ${tag}` : `GlobalId ${r.global_id}`;
}

/* ---------- SmartPlant P&ID (SDx-like) ---------- */
function pidDrawing(s) {
  const bubble = (x, y, t, n) => `<g class="pid-hot" data-tag="SCS-${t}-${n}${s}"><circle cx="${x}" cy="${y}" r="15" class="inst"/><line x1="${x - 15}" y1="${y}" x2="${x + 15}" y2="${y}" class="thin"/><text x="${x}" y="${y - 3}" class="it">${t}</text><text x="${x}" y="${y + 9}" class="it">${n}${s}</text><rect class="hit" x="${x - 19}" y="${y - 19}" width="38" height="38" rx="4"/></g>`;
  const label = (x, y, w, tag, text, sub) => `<g class="pid-hot" data-tag="${tag}"><rect class="hit" x="${x - 4}" y="${y - 12}" width="${w}" height="${sub ? 30 : 17}" rx="3"/><text x="${x}" y="${y}" class="eq">${text}</text>${sub ? `<text x="${x}" y="${y + 12}" class="sub">${sub}</text>` : ''}</g>`;
  return `
  <svg class="pid-sheet" viewBox="0 40 860 474" preserveAspectRatio="xMidYMid meet">
    <rect x="6" y="6" width="848" height="508" class="sheet"/>
    <rect x="16" y="16" width="828" height="488" class="frameline"/>
    ${[...Array(8)].map((_, i) => `<text x="${68 + i * 103.5}" y="13" class="zone">${i + 1}</text>`).join('')}
    ${['A', 'B', 'C', 'D'].map((c, i) => `<text x="10" y="${80 + i * 122}" class="zone">${c}</text>`).join('')}
    <rect x="96" y="74" width="600" height="330" class="module"/>
    ${label(104, 92, 152, `SCS-LM-2100${s}`, `LM-2100${s}`, `LIQUID PUMP MODULE ${s}`)}
    <!-- suction -->
    <path d="M40 300H96" class="line"/><path d="M96 300H330" class="line"/>
    <path d="M52 292l12 8-12 8z M76 292l-12 8 12 8z" class="sym"/>
    ${label(34, 330, 62, `SCS-HC-2102${s}`, `HC-2102${s}`)}
    ${label(150, 292, 108, `DN250-PL-211${s === 'A' ? 1 : 3}`, `DN250-PL-211${s === 'A' ? 1 : 3}`)}
    <path d="M270 300v-52" class="thin dash"/>${bubble(270, 232, 'PT', '2101')}
    <!-- pump -->
    <g class="pid-hot pump" data-tag="SCS-P-2101${s}">
      <circle cx="368" cy="300" r="38" class="equip"/><path d="M368 262 L404 286 L368 300z" class="equipfill"/><path d="M344 338h48l8 14h-64z" class="equip"/>
      <rect class="hit" x="322" y="254" width="92" height="104" rx="5"/>
    </g>
    ${label(338, 378, 74, `SCS-P-2101${s}`, `P-2101${s}`, 'LIQUID PUMP')}
    <!-- motor -->
    <path d="M368 262v-40" class="shaft"/>
    <g class="pid-hot" data-tag="SCS-PM-2101${s}"><circle cx="368" cy="196" r="26" class="equip"/><text x="368" y="202" class="mtext">M</text><rect class="hit" x="338" y="166" width="60" height="60" rx="5"/></g>
    ${label(402, 180, 74, `SCS-PM-2101${s}`, `PM-2101${s}`, '1700 kW')}
    <path d="M342 196h-40" class="thin dash"/>${bubble(286, 150, 'TT', '2101')}<path d="M296 162l10 22" class="thin dash"/>
    <path d="M394 196h150v-80" class="elec"/>
    <g class="pid-hot" data-tag="SCS-EC-2101${s}"><rect x="530" y="96" width="28" height="20" class="equip"/><path d="M536 106h16" class="thin"/><rect class="hit" x="524" y="90" width="40" height="32" rx="4"/></g>
    ${label(566, 110, 70, `SCS-EC-2101${s}`, `EC-2101${s}`, 'HV WET-MATE')}
    <!-- discharge -->
    <path d="M404 286H696" class="line"/><path d="M696 286H800" class="line"/>
    <path d="M748 278l12 8-12 8z M772 278l-12 8 12 8z" class="sym"/>
    ${label(730, 316, 62, `SCS-HC-2103${s}`, `HC-2103${s}`)}
    ${label(440, 278, 108, `DN200-PL-211${s === 'A' ? 2 : 4}`, `DN200-PL-211${s === 'A' ? 2 : 4}`)}
    <path d="M580 286v-46" class="thin dash"/>${bubble(580, 224, 'PT', '2102')}
    <path d="M640 286v46" class="thin dash"/>${bubble(640, 348, 'FT', '2101')}
    <path d="M622 278v16M658 278v16" class="thin"/>
    <!-- title block -->
    <g class="tb"><rect x="604" y="424" width="240" height="80"/><path d="M604 446h240M604 468h240M724 468v36M604 486h240"/>
      <text x="612" y="439" class="tbh">JIC SUBSEA COMPRESSION STATION</text>
      <text x="612" y="461" class="tbt">P&amp;ID, LIQUID PUMP MODULE ${s}</text>
      <text x="612" y="481" class="tbs">DWG NO</text><text x="650" y="481" class="tbt">JIC-SCS-PR-PID-210${s === 'A' ? 1 : 2}</text>
      <text x="732" y="481" class="tbs">REV</text><text x="756" y="481" class="tbt">C3</text>
      <text x="612" y="499" class="tbs">STATUS</text><text x="650" y="499" class="tbt">AFC</text><text x="732" y="499" class="tbs">SHT</text><text x="756" y="499" class="tbt">1 OF 1</text></g>
  </svg>`;
}
function renderPid(el) {
  el.innerHTML = `
    <div class="sdx">
      <div class="sdx-bar"><b>Drawings</b><span class="crumb">JIC › SCS › Process › <span class="dwg mono"></span></span><span class="grow"></span><span class="sdx-chip">Rev C3</span><span class="sdx-chip ok">Approved for construction</span></div>
      <div class="sdx-body">
        <div class="sdx-canvas">
          <div class="sdx-tools">${['up', 'chev', 'grid', 'tag', 'search', 'max'].map((i) => `<span>${ic(i, 14)}</span>`).join('')}</div>
          <div class="sdx-draw"></div>
          <div class="sdx-float" hidden></div>
        </div>
        <aside class="sdx-side">
          <div class="sdx-tabs"><span class="on">Properties</span><span>Related items</span></div>
          <div class="sdx-props"></div>
        </aside>
      </div>
    </div>`;
  syncPid(el, null);
}
function syncPid(el, tag) {
  const r = REG[tag];
  const sub = r?.subsystem?.startsWith('21-02') ? 'B' : 'A';
  const draw = $('.sdx-draw', el);
  if (draw.dataset.sheet !== sub) { draw.dataset.sheet = sub; draw.innerHTML = pidDrawing(sub); }
  $('.dwg', el).textContent = `JIC-SCS-PR-PID-210${sub === 'A' ? 1 : 2}`;
  const p = PIDTAG[tag];
  const rows = p ? [['Item tag', p.pid_tag], ['Kind', p.kind.replace('_', ' ')], ...Object.entries(p.data).map(([k, v]) => { const a = attrLabel(k); return [a.label, `${fmtVal(v)} ${a.unit}`, k]; }), ['Drawing', p.drawing]] : [];
  const fl = $('.sdx-float', el);
  const at = p && state.attr && p.data[state.attr] != null ? state.attr : null;
  fl.hidden = !at;
  if (at) fl.innerHTML = `<b class="mono">${esc(p.pid_tag)}</b><span data-attr="${at}">${attrLabel(at).label} <b>${fmtVal(p.data[at])} ${attrLabel(at).unit}</b></span>`;
  $('.sdx-props', el).innerHTML = p
    ? `<div class="sdx-obj"><span class="sdx-ico">${ic('tag', 13)}</span><div><b class="mono">${esc(p.pid_tag)}</b><small>${esc(r?.description || '')}</small></div></div>` + rows.map(([k, v, key]) => `<div class="kv"${key ? ` data-attr="${key}"` : ''}><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')
    : '<div class="sdx-empty">Select an item on the drawing.</div>';
}

/* ---------- iPIMS Asset Register (Omega 365 layout) ---------- */
function omegaTop(colour, crumb) {
  return `<div class="om-top" style="--om:${colour}">${ic('log', 13)}${ic('home', 13)}<span>${crumb}</span><span class="grow"></span><span class="om-ctx">Context ▾</span>${ic('bell', 13)}<span class="om-av">AR</span></div>`;
}
function renderRegister(el) {
  el.innerHTML = `
    <div class="om">
      ${omegaTop('#49b3ae', 'JIC - Subsea Compression : Asset Register')}
      <div class="om-body">
        <div class="om-left">
          <div class="om-title"><b>Asset Register</b> ▾ <span class="om-btn">Tasks ▾</span><span class="om-seg"><span>Show objects for domain</span><span class="on">Show objects for context</span></span></div>
          <div class="om-grid">
            <div class="om-h"><span></span><span>Tag No</span><span>Description</span><span>Component Type</span><span>Sub-system</span></div>
            <div class="om-f"><span>${ic('search', 11)}</span><span>${ic('filter', 11)}</span><span>${ic('filter', 11)}</span><span>${ic('filter', 11)}</span><span class="act">In list (2) ✕</span></div>
            <div class="om-rows">${DATA.register.filter((r) => r.subsystem.startsWith('21-')).map((r) => `
              <div class="om-r" data-tag="${r.tag}"><span><i class="cb"></i></span><span class="lnk">${r.tag}</span><span>${esc(r.description)}</span><span>${esc(r.equipment_class_name)}</span><span>${esc(r.subsystem)}</span></div>`).join('')}
            </div>
          </div>
        </div>
        <div class="om-rail"><span>Details</span><span>Filters</span><span>Column Layout</span></div>
        <div class="om-detail"></div>
      </div>
    </div>`;
  syncRegister(el, null);
}
function syncRegister(el, tag) {
  const r = REG[tag];
  const d = $('.om-detail', el);
  if (!r) { d.innerHTML = '<div class="om-empty">Select an object in the register.</div>'; return; }
  const req = required(r);
  const right = rightOf('register');
  const ro = right !== 'Write';
  const pend = state.pending?.[tag];
  const field = (l, v, cls = '') => `<label class="om-field ${cls}"><span>${l}</span><span class="inp">${esc(v)}</span></label>`;
  d.innerHTML = `
    <div class="om-form">
      ${field('Object Type', 'Tag/Object', 'sel')}${field('Name / Tag No', r.tag)}${field('Component Type', r.equipment_class_name, 'sel')}
      ${field('Description', r.description)}${field('Parent', r.parent_tag || '', 'sel')}${field('Supplied By', r.vendor, 'sel')}
    </div>
    <div class="om-actions${ro ? ' ro' : ''}"><button class="om-btn fill" data-om="save">Save</button><span class="om-btn grey">Cancel</span><button class="om-btn" data-om="submit">Submit for Approval</button><span class="om-btn free">Audit Trail</span><span class="om-btn free">View in BIM (3D)</span></div>
    ${right === 'Read-only' ? '<div class="om-note">You have read-only access to Asset Register. Changes cannot be saved or submitted.</div>' : ''}
    ${right === 'Approver' && pend ? `<div class="om-note wf">Workflow WF-000231 is waiting for your approval. <button class="om-btn fill" data-om="approve">Approve</button> <span class="om-btn">Reject</span></div>` : ''}
    ${right === 'Write' && pend ? `<div class="om-note wf">Submitted for approval. Workflow WF-000231 · Step 1 of 2 · Approver: Mei Sato</div>` : ''}
    <div class="om-tabs"><span class="on">Details</span><span>Documents</span><span>Activities &amp; Workflows</span><span>Related Objects</span><span>QC-Status</span><span>DFO Requirements</span><span>Log Entries</span></div>
    <div class="om-sec"><span>Details</span><span class="om-hide"><i></i> Hide blanks</span></div>
    <div class="om-props">
      ${Object.entries(r.attributes).map(([k, v]) => { const a = attrLabel(k); return `
        <div class="om-p${v == null ? ' blank' : ''}" data-attr="${k}"><span>${a.label}${req.has(k) ? '<sup>*</sup>' : ''}</span><span class="v"><input value="${esc(fmtVal(v ?? (pend?.[k] ?? '')))}" ${v == null && !ro && !pend ? '' : 'readonly'} aria-label="${a.label}">${v == null && pend?.[k] ? '<i class="om-pend">Pending approval</i>' : ''}<em>${a.unit}</em></span></div>`; }).join('')}
      <div class="om-p"><span>Vendor Tag</span><span class="v"><input value="${esc(r.vendor_tag)}" readonly><em></em></span></div>
      <div class="om-p"><span>P&amp;ID Tag</span><span class="v"><input value="${esc(r.pid_tag)}" readonly><em></em></span></div>
    </div>`;
  const row = $(`.om-r[data-tag="${tag}"]`, el);
  if (row) { const box = $('.om-rows', el); const top = row.offsetTop - box.offsetTop; if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 26) box.scrollTop = Math.max(0, top - 52); }
}

/* ---------- iPIMS DMS (Omega 365 document register) ---------- */
function renderDms(el) {
  el.innerHTML = `
    <div class="om dms">
      ${omegaTop('#4a86b8', 'JIC - Subsea Compression | Document Register')}
      <div class="om-body">
        <div class="om-left">
          <div class="om-title"><b>Document Register</b> <span class="om-btn">${ic('filter', 11)} Filter ▾</span><span class="om-btn">Reports ▾</span></div>
          <div class="om-grid docs">
            <div class="om-h"><span></span><span>Rev</span><span>Document No. / Name</span><span>Document Title</span></div>
            <div class="om-f"><span>${ic('search', 11)}</span><span>${ic('filter', 11)}</span><span>${ic('search', 11)}</span><span>${ic('search', 11)}</span></div>
            <div class="om-rows"></div>
          </div>
        </div>
        <div class="om-detail dms-prev"></div>
      </div>
    </div>`;
  syncDms(el, null);
}
function datasheetPage(tag) {
  const ds = DS[tag], r = REG[tag], doc = DOCS[ds.document];
  const rows = Object.entries(ds.values).map(([k, v], i) => { const a = attrLabel(k); return `<tr data-attr="${k}"><td>${String(i + 1).padStart(2, '0')}</td><td>${a.label}</td><td class="v">${esc(fmtVal(v))}</td><td>${a.unit}</td></tr>`; }).join('');
  return `
    <div class="page">
      <div class="pg-head"><div><b>${esc(ds.vendor.toUpperCase())}</b><small>Subsea rotating equipment</small></div><div class="pg-title">${esc((r.equipment_class_name || 'Equipment').toUpperCase())} DATA SHEET</div><div class="pg-no"><small>Document no.</small><b>${esc(ds.document)}</b><small>Rev ${esc(doc?.revision || ds.revision)} · Sheet 1 of 3</small></div></div>
      <table class="pg-meta"><tr><td>Tag no.</td><td><span class="pg-tag" data-tag="${tag}">${tag}</span></td><td>Vendor tag</td><td>${esc(ds.vendor_tag)}</td></tr><tr><td>Service</td><td>${esc(r.description)}</td><td>Sub-system</td><td>${esc(r.subsystem)}</td></tr></table>
      <table class="pg-data"><thead><tr><th>No.</th><th>Operating and design data</th><th>Value</th><th>Unit</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="pg-foot"><span>Issued for: ${esc(doc?.status || '')}</span><span>Checked: T. Halvorsen</span><span>Approved: K. Lindqvist</span></div>
    </div>`;
}
function syncDms(el, tag, open) {
  const r = REG[tag];
  const docs = r ? Object.entries(r.documents).map(([k, n]) => ({ kind: k, ...(DOCS[n] || { number: n, title: DOC_TYPES[k], revision: '' }) })) : [];
  const current = open || r?.documents?.Datasheet;
  $('.om-rows', el).innerHTML = docs.map((d) => `<div class="om-r${d.number === current ? ' cur' : ''}" data-doc="${d.number}"><span><i class="cb"></i></span><span>${d.revision}</span><span class="lnk">${d.number}</span><span>${ic('doc', 11)} ${esc(d.title)}</span></div>`).join('') || '<div class="om-none">No documents for the current context.</div>';
  const prev = $('.dms-prev', el);
  const doc = DOCS[current];
  if (!doc) { prev.innerHTML = '<div class="om-empty">Select a document.</div>'; return; }
  const isSheet = doc.type === 'Datasheet' && DS[tag];
  prev.innerHTML = `
    <div class="dms-head"><div><b>${esc(doc.title)}</b><span class="mono">${doc.number}</span></div><span class="dms-status">Released</span></div>
    <div class="om-tabs"><span class="on">Preview</span><span>Settings</span><span>Attachments</span><span>Workspace</span><span class="grow"></span><small>Rev ${doc.revision} · ${esc(doc.status)}</small></div>
    <div class="pdf"><div class="pdf-bar">${ic('log', 12)}<span>${doc.number}_${doc.revision}.pdf</span><span class="grow"></span><span>1 / 3</span><span>−</span><span>100%</span><span>+</span></div>
    <div class="pdf-scroll">${isSheet ? datasheetPage(tag) : `<div class="page blankpage"><div class="pg-title">${esc(doc.type.toUpperCase())}</div><small>${doc.number} · Rev ${doc.revision}</small></div>`}</div></div>`;
}

/* ---------- iPIMS CMS ---------- */
function renderCms(el) {
  el.innerHTML = `
    <div class="om cms">
      ${omegaTop('#49b3ae', 'JIC - Subsea Compression : Completion Management')}
      <div class="om-body">
        <div class="om-left">
          <div class="om-title"><b>Check Sheets</b> ▾ <span class="om-btn">Tasks ▾</span><span class="om-seg"><span>MC</span><span class="on">RFC</span><span>RFSU</span></span></div>
          <div class="om-grid itr">
            <div class="om-h"><span></span><span>Check Sheet</span><span>Tag No</span><span>Type</span><span>Form</span><span>Result</span><span>Completed</span></div>
            <div class="om-f"><span>${ic('search', 11)}</span><span>${ic('filter', 11)}</span><span>${ic('filter', 11)}</span><span>${ic('filter', 11)}</span><span></span><span>${ic('filter', 11)}</span><span></span></div>
            <div class="om-rows">${DATA.itrs.slice(0, 60).map((i) => `<div class="om-r" data-tag="${i.tag}"><span><i class="cb"></i></span><span class="lnk">${i.id}</span><span>${i.tag}</span><span>${i.type}</span><span>${i.form}</span><span><b class="res ${i.status === 'Complete' ? 'pass' : 'open'}">${i.status === 'Complete' ? 'Pass' : 'Outstanding'}</b></span><span>${fmtDate(i.completed)}</span></div>`).join('')}</div>
          </div>
        </div>
        <div class="om-detail cms-d"></div>
      </div>
    </div>`;
  syncCms(el, null);
}
function syncCms(el, tag) {
  const r = REG[tag];
  const sub = (r?.subsystem || '21-01').slice(0, 5);
  const s = DATA.subsystems.find((x) => x.subsystem === sub);
  const punch = DATA.punch.filter((p) => p.subsystem === sub && (!tag || p.tag === tag || true)).slice(0, 9);
  $('.cms-d', el).innerHTML = `
    <div class="cms-sum"><div><small>Sub-system</small><b>${sub} ${esc(s.name)}</b></div><div><small>Check sheets</small><b class="num">${s.itr_complete} / ${s.itr_total}</b></div><div><small>Punch A open</small><b class="num">${s.punch_a_open}</b></div><div><small>Punch B open</small><b class="num">${s.punch_b_open}</b></div><div><small>MC</small><b>${fmtDate(s.mc_date)}</b></div><div><small>RFC</small><b>${fmtDate(s.rfc_date)}</b></div></div>
    <div class="om-tabs"><span class="on">Punch Items</span><span>Certificates</span><span>Documents</span><span>Log Entries</span></div>
    <div class="om-grid punch"><div class="om-h"><span>Punch No</span><span>Tag No</span><span>Cat</span><span>Description</span><span>Status</span></div>
    <div class="om-rows">${punch.map((p) => `<div class="om-r" data-tag="${p.tag}"><span class="lnk">${p.id}</span><span>${p.tag}</span><span><b class="cat ${p.category}">${p.category}</b></span><span>${esc(p.description)}</span><span>${p.status}</span></div>`).join('')}</div></div>`;
}

/* ---------- Primavera P6 EPPM ---------- */
const T0 = Date.parse('2026-06-01'), T1 = Date.parse('2027-07-01');
const tx = (iso) => Math.max(0, Math.min(100, ((Date.parse(iso) - T0) / (T1 - T0)) * 100));
function renderSchedule(el) {
  const months = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
  const groups = ['21-01', '21-02'].map((sub) => ({ sub, name: DATA.subsystems.find((s) => s.subsystem === sub).name, acts: DATA.activities.filter((a) => a.subsystem === sub && a.stage !== 'ENG' && a.stage !== 'PO') }));
  const bar = (a) => {
    const s = a.actual_start || a.forecast_start || a.baseline_start, f = a.actual_finish || a.forecast_finish || a.baseline_finish;
    if (a.type.includes('milestone')) return `<i class="ms" style="left:${tx(f)}%"></i>`;
    const l = tx(s), w = Math.max(0.6, tx(f) - l);
    return `<i class="bl" style="left:${tx(a.baseline_start)}%;width:${Math.max(0.6, tx(a.baseline_finish) - tx(a.baseline_start))}%"></i><i class="bar ${a.status}${a.critical ? ' crit' : ''}" style="left:${l}%;width:${w}%"><b style="width:${a.percent_complete}%"></b></i>`;
  };
  el.innerHTML = `
    <div class="p6">
      <div class="p6-top"><b>PRIMAVERA</b> P6 EPPM<span class="grow"></span><span>Welcome, Ana Reyes ▾</span><span>Help ▾</span></div>
      <div class="p6-tabs"><span>Dashboards</span><span>Portfolios</span><span class="on">Projects</span><span>Resources</span><span>Approvals</span><span>Reports</span></div>
      <div class="p6-sub"><span>EPS</span><span class="on">Activities</span><span>Team Usage</span><span>Assignments</span><span>Issues</span><span>Documents</span><span>Risks</span></div>
      <div class="p6-title">Activities of JIC Subsea Compression, Current Schedule <small>Data date 13-Dec-26</small></div>
      <div class="p6-main">
        <div class="p6-grid">
          <div class="p6-h"><span>ID/Code</span><span>Name</span><span>Start</span><span>Finish</span><span>Float</span></div>
          ${groups.map((g) => `<div class="p6-wbs"><span>⊟ S${g.sub.replace('-', '.')}</span><span>${esc(g.name)}</span></div>` + g.acts.map((a) => `<div class="p6-r" data-act="${a.id}" data-tags="${a.subsystem}"><span>${a.id}</span><span>${esc(a.name.split(':')[0])}</span><span>${fmtDate(a.actual_start || a.forecast_start || a.baseline_start)}${a.actual_start ? ' A' : ''}</span><span>${fmtDate(a.actual_finish || a.forecast_finish || a.baseline_finish)}${a.actual_finish ? ' A' : ''}</span><span>${a.total_float_days ?? ''}</span></div>`).join('')).join('')}
        </div>
        <div class="p6-gantt">
          <div class="p6-scale"><div class="yr"><span style="flex:7">2026</span><span style="flex:6">2027</span></div><div class="mo">${months.map((m) => `<span>${m}</span>`).join('')}</div></div>
          <div class="p6-bars"><i class="dd" style="left:${tx('2026-12-13')}%"></i>
          ${groups.map((g) => `<div class="p6-b wbs"><i class="sum" style="left:${tx(g.acts[0].baseline_start)}%;right:${100 - tx(g.acts[g.acts.length - 1].baseline_finish)}%"></i></div>` + g.acts.map((a) => `<div class="p6-b" data-tags="${a.subsystem}">${bar(a)}</div>`).join('')).join('')}</div>
        </div>
      </div>
      <div class="p6-det"><span class="on">General</span><span>Status</span><span>Relationships</span><span>Codes</span><span>Notebooks</span><span>WBS Milestones</span></div>
    </div>`;
}
function syncSchedule(el, tag) {
  const sub = REG[tag]?.subsystem?.slice(0, 5);
  $$('[data-tags]', el).forEach((n) => n.classList.toggle('is-ctx', !!sub && n.dataset.tags === sub));
}

/* ---------- Derived: validation findings (UC3) ---------- */
const CLASSES = {
  conflict: ['Confirmed', ['confirmed_discrepancy', 'conflicting_records', 'conflicting_reports', 'association_conflicting', 'association_duplicate', 'duplicate', 'relationship_defect']],
  gap: ['Gap', ['attribute_gap_absent_value', 'attribute_gap_no_evidence', 'tag_gap', 'association_missing', 'records_missing', 'records_incomplete', 'records_unavailable', 'outstanding_requirement']],
  uncertain: ['Uncertain', ['uncertain', 'extraction_uncertainty', 'association_uncertain', 'mapping_inferred']],
  na: ['Not assessable', ['not_assessable']],
  ok: ['Cleared', ['not_applicable_confirmed', 'no_discrepancy_after_unit_conversion']],
};
const groupOf = (d) => Object.keys(CLASSES).find((g) => CLASSES[g][1].includes(d.classification)) || 'uncertain';
const words = (s) => { const t = String(s).replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1); };
const attrKey = (prop) => { const [head, ...unit] = String(prop || '').split('_'); return [head.replace(/([a-z0-9])([A-Z])/g, '$1_$2'), ...unit].join('_').toLowerCase(); };
function renderFindings(el) {
  const counts = {};
  DATA.defects.forEach((d) => { const g = groupOf(d); counts[g] = (counts[g] || 0) + 1; });
  const src = (l, v, diff, has) => `<span class="src${diff ? ' diff' : ''}${v == null ? ' nil' : ''}"><small>${l}</small><b class="num">${has ? (v == null ? 'blank' : esc(fmtVal(v))) : 'n/a'}</b></span>`;
  const run = DATA.run, when = `${+run.started.slice(8, 10)} Dec ${run.started.slice(11, 16)}`;
  el.innerHTML = `
    <div class="fd">
      <div class="fd-run"><span>Run <b>${when}</b></span><span>Register <b>${esc(run.source_versions['Asset register'])}</b></span><span>ECL <b>${esc(run.source_versions.ECL.split(' (')[0])}</b></span><span class="grow"></span><button class="btn" data-act="rerun">${ic('refresh', 12)}Re-run</button></div>
      <div class="fd-bar"><span class="chip on">All <b class="num">${DATA.defects.length}</b></span>${Object.entries(CLASSES).map(([g, [label]]) => `<span class="chip"><i class="sv ${g}"></i>${label} <b class="num">${counts[g] || 0}</b></span>`).join('')}<span class="grow"></span><span class="chip dashed">+ System</span><span class="chip dashed">+ PO</span></div>
      <div class="fd-rows">${DATA.defects.map((d) => { const g = groupOf(d); const hasVals = !!d.attribute && 'register_value' in d; const all = d.differing_source === 'all'; return `
        <div class="fd-r" data-tag="${esc(d.tag)}" data-attr-key="${attrKey(d.attribute)}">
          <span class="l1"><i class="sv ${g}"></i><b>${words(d.type)}</b><span class="mono tg">${esc(d.tag)}</span><span class="basis">${words(d.classification).toLowerCase()}</span></span>
          <span class="vals">${hasVals ? src('Register', d.register_value, all || d.differing_source === 'register', true) + src('Datasheet', d.datasheet_value, all || d.differing_source === 'datasheet', 'datasheet_value' in d) + src('P&amp;ID', d.pid_value, all || d.differing_source === 'pid', 'pid_value' in d) : `<span class="note">${esc(d.summary.length > 74 ? d.summary.slice(0, 72) + '…' : d.summary)}</span>`}</span>
          <span class="l2" title="${esc(d.summary)}"><span class="mono">${d.id}</span>${d.attribute ? `<span class="mono">${esc(d.attribute)}</span>` : ''}<span title="${esc(DATA.rules[d.rule] || '')}">rule ${d.rule}</span>${d.document ? `<span class="mono">${esc(d.document)} rev ${esc(d.revision || '')}</span>` : ''}${d.po_number ? `<span class="mono">${d.po_number}</span>` : ''}</span>
        </div>`; }).join('')}</div>
    </div>`;
}

/* ---------- Derived: material tracking (UC4) ---------- */
function renderTracking(el) {
  const stages = ['PO placed', 'Fabrication complete', 'FAT complete', 'Load-out', 'Received'];
  el.innerHTML = `
    <div class="fd tr">
      <div class="fd-bar"><span class="chip on">System 21 Liquid Pumping</span><span class="chip"><i class="sv ok"></i>Cleared</span><span class="chip"><i class="sv gap"></i>Outstanding</span><span class="chip"><i class="sv uncertain"></i>Unknown</span></div>
      <div class="fd-h"><span>Package</span><span>Tag</span>${stages.map((s) => `<span>${s.replace(' complete', '').replace(' placed', '')}</span>`).join('')}<span>Clearance</span></div>
      <div class="fd-rows">${DATA.pos.flatMap((po) => DATA.register.filter((r) => po.subsystem.startsWith(r.subsystem.slice(0, 5))).slice(0, 10).map((r, i) => `
        <div class="fd-r" data-tag="${r.tag}"><span class="mono">${po.po_number}</span><span class="mono">${r.tag}</span>${stages.map((s) => { const m = po.milestones.find((x) => x.name === s); return `<span class="num st ${m?.actual ? 'done' : 'todo'}">${m?.actual ? fmtDate(m.actual) : '—'}</span>`; }).join('')}<span>${i % 7 === 3 ? '<i class="sv gap"></i>1 outstanding' : i % 5 === 4 ? '<i class="sv uncertain"></i>Unknown' : '<i class="sv ok"></i>Cleared'}</span></div>`)).join('')}</div>
    </div>`;
}

/* ---------- Falkor Surface (dark, light fidelity) ---------- */
function renderFalkor(el) {
  el.innerHTML = `
    <div class="fk">
      <nav>${['home', 'cube', 'grid', 'log', 'bell'].map((i, n) => `<span class="${n === 1 ? 'on' : ''}">${ic(i, 15)}</span>`).join('')}</nav>
      <div class="fk-main">
        <div class="fk-search">${ic('search', 14)}<span class="fk-q">Search tags, systems, documents</span></div>
        <div class="fk-kpis"><div><small>Tags in context</small><b class="num">${DATA.register.length}</b></div><div><small>Open punch</small><b class="num">${DATA.punch.filter((p) => p.status === 'Open').length}</b></div><div><small>First compression</small><b>${fmtDate(DATA.scheduleSummary.forecast_first_compression)}</b></div><div><small>Variance</small><b class="num warn">+${DATA.scheduleSummary.variance_days} d</b></div></div>
        <div class="fk-list">${DATA.register.filter((r) => r.equipment_class !== 'instrument').slice(0, 8).map((r) => `<div class="fk-r" data-tag="${r.tag}"><i></i><span class="mono">${r.tag}</span><span>${esc(r.description)}</span></div>`).join('')}</div>
      </div>
    </div>`;
}

/* ---------- ECL (read-only) ---------- */
function renderEcl(el) {
  const c = DATA.ecl.find((e) => e.equipment_class === 'pump');
  el.innerHTML = `
    <div class="ecl">
      <div class="ecl-top"><b>Engineering Class Library</b><span>${esc(c.ecl_version || '')}</span><span class="grow"></span><span>${ic('lock', 12)} Read only</span></div>
      <div class="ecl-body"><div class="ecl-tree"><b>Mechanical</b><span>Compressor</span><span class="on">Pump</span><span>Heat exchanger</span><span>Vessel</span><b>Electrical</b><span>Transformer</span><span>Switchgear</span></div>
      <div class="ecl-tbl"><div class="ecl-h"><span>Required attribute</span><span>Property</span><span>Applies to</span></div>${c.required_attributes.map((a) => `<div class="ecl-r" data-attr="${a.key}"><span>${attrLabel(a.key).label}</span><span class="mono">${a.property}</span><span>${c.name}</span></div>`).join('')}</div></div>
    </div>`;
}

const PANELS = {
  model: { title: '3D Model', kind: 'derived', trust: ['Derived', 'model rev C3 · synced', '2 h ago'], host: 'capitcalc-twin', render: renderModel, sync: syncModel },
  pid: { title: 'SmartPlant P&ID', kind: 'live', host: 'capitcalc-pid', render: renderPid, sync: syncPid },
  register: { title: 'iPIMS Asset Register', kind: 'live', host: 'capitcalc-register', render: renderRegister, sync: syncRegister },
  dms: { title: 'iPIMS DMS', kind: 'live', host: 'capitcalc-docs', render: renderDms, sync: syncDms },
  cms: { title: 'iPIMS CMS', kind: 'live', host: 'capitcalc-completions', render: renderCms, sync: syncCms },
  schedule: { title: 'Primavera', kind: 'live', host: 'capitcalc-schedule', render: renderSchedule, sync: syncSchedule },
  findings: { title: 'Validation findings', kind: 'derived', trust: ['Derived', 'validation run', '13 Dec 02:00'], host: 'capitcalc', render: renderFindings, sync() {} },
  tracking: { title: 'Material tracking', kind: 'derived', trust: ['Derived', 'vendor feed 13 Dec 06:00 · synced', '41 min ago'], host: 'capitcalc', render: renderTracking, sync() {} },
  falkor: { title: 'Falkor Surface', kind: 'live', host: 'capitcalc-twin', render: renderFalkor, sync() {} },
  ecl: { title: 'ECL', kind: 'live', host: 'capitcalc-classes', render: renderEcl, sync() {} },
};

/* Four demo personas. Each app decides the right; the shell only displays what the app reports. */
const PERSONAS = {
  engineer: { name: 'Ana Reyes', av: 'AR', role: 'Package engineer' },
  reviewer: { name: 'Tom Becker', av: 'TB', role: 'Project reviewer' },
  approver: { name: 'Mei Sato', av: 'MS', role: 'Approver' },
  planner: { name: 'Luis Ortega', av: 'LO', role: 'Planner' },
};
const RIGHTS = {
  engineer: { register: 'Write', dms: 'Write', cms: 'Write', pid: 'Read-only', schedule: 'Read-only', model: 'Viewer', falkor: 'Viewer', ecl: 'Read-only' },
  reviewer: { register: 'Read-only', dms: 'Read-only', cms: 'Read-only', pid: 'Read-only', schedule: 'Read-only', model: 'Viewer', falkor: 'Viewer', ecl: 'Read-only' },
  approver: { register: 'Approver', dms: 'Read-only', cms: 'Approver', pid: 'Read-only', schedule: 'Read-only', model: 'Viewer', falkor: 'Viewer', ecl: 'Read-only' },
  planner: { register: 'No access', dms: 'Read-only', cms: 'No access', pid: 'Read-only', schedule: 'Write', model: 'Viewer', falkor: 'Viewer', ecl: 'Read-only' },
};
const session = Object.fromEntries(Object.keys(PANELS).map((id) => [id, 'engineer']));
const rightOf = (id) => (session[id] ? RIGHTS[session[id]][id] : null);
