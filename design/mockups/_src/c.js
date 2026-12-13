/* Direction C only: the pinned context card in the spine. */
function renderSide() {
  const side = $('.side'); if (!side) return;
  const r = REG[state?.tag];
  if (!r) { side.innerHTML = '<div class="cc-empty">No shared context. Type a tag, or click one in any panel.</div>'; return; }
  const row = (k, v, extra = '') => `<div class="cc-row"><span>${k}</span><span class="mono">${v}</span>${extra}</div>`;
  const crit = ['design_pressure_barg', 'discharge_pressure_barg', 'rated_power_kw'].filter((k) => k in r.attributes);
  side.innerHTML = `
    <div class="cc-id">${r.tag}</div><div class="cc-desc">${esc(r.description)} · ${esc(r.equipment_class_name)}</div>
    <div class="cc-sec"><h4>Aliases</h4>${aliasesOf(r).map((a) => row(a.kind.replace('&', '&amp;'), esc(a.text), `<span class="prov ${a.prov}">${a.prov}${a.conf ? ' ' + a.conf : ''}</span>`)).join('')}</div>
    <div class="cc-sec"><h4>Systems</h4>${row('System', esc(r.system))}${row('Sub-system', esc(r.subsystem))}${row('Parent', r.parent_tag || '—')}</div>
    <div class="cc-sec"><h4>Critical attributes</h4>${crit.map((k) => { const a = attrLabel(k); const v = r.attributes[k]; return row(a.label, v == null ? '<span class="blank">blank in register</span>' : `${fmtVal(v)} ${a.unit}`); }).join('')}</div>
    <div class="cc-sec"><h4>Vendor data</h4>${row('Vendor', esc(r.vendor))}</div>
    <div class="cc-sec"><h4>Documents by type</h4>${Object.entries(r.documents).map(([k, n]) => row(DOC_TYPES[k], n, `<span class="prov">${DOCS[n]?.revision || ''}</span>`)).join('')}</div>`;
}
