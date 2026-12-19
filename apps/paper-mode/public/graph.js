// Paper mode's relations graph (papers/pa.85), from the v3 mockup's flat graph and Jordan's note on it (19 December
// 2026): "Don't need vertical separation, can have subgroups that overlap ... the graph view should make those
// immediately apparent", and "a view of this where we preferentially float by year ... might be nice".
// So: no lanes. Papers are placed by a small force layout, pulled toward the anchor of each category they belong to,
// so a paper in two categories sits between them. Each category is a soft outline drawn around its papers; where two
// outlines overlap, the papers in both are inside both. Shapes still tell the first category (one ink, no colours),
// fuller shapes mean understood more deeply, a suggested link is dashed, and hovering writes each link's gist.
// "Float by year" pulls papers left to right by publication year, keeping the categories as outlines.
const SVGNS = 'http://www.w3.org/2000/svg'
const SHAPES = { affordances: 'circle', planning: 'square', dynamics: 'triangle', beside: 'diamond' }
const LEVEL_FILL = { heard: 0, skimmed: 0.35, result: 0.7, method: 1 }
const shapePath = (kind, r) => {
  if (kind === 'square') { const s = r * 0.88; return `M${-s},${-s}H${s}V${s}H${-s}Z` }
  if (kind === 'triangle') { const s = r * 1.2; return `M0,${-s}L${s * 0.95},${s * 0.68}H${-s * 0.95}Z` }
  if (kind === 'diamond') { const s = r * 1.18; return `M0,${-s}L${s},0L0,${s}L${-s},0Z` }
  return `M${-r},0A${r},${r} 0 1 0 ${r},0A${r},${r} 0 1 0 ${-r},0Z`
}
const shapeIcon = (kind, size = 12) => `<svg width="${size}" height="${size}" viewBox="-7 -7 14 14" aria-hidden="true"><path d="${shapePath(kind, 5)}" fill="currentColor" fill-opacity=".55" stroke="currentColor" stroke-width="1.2"/></svg>`

function graphData() {
  const nodes = new Map()
  for (const p of DATA.papers) nodes.set(p.key, { key: p.key, cite: p.cite, title: p.title, cats: p.state.cats ?? [], level: p.state.level, depth: p.state.depth, year: p.year, ghost: false })
  const edges = RELATIONS.relations.filter(r => r.status !== 'dismissed').map(r => ({ ...r }))
  for (const r of edges) for (const k of [r.a, r.b]) if (!nodes.has(k)) {
    const o = OUTSIDE[k] ?? { cite: k, title: k }
    nodes.set(k, { key: k, cite: o.cite, title: o.title, venue: o.venue, cats: [], ghost: true, year: +(o.cite.match(/\((\d{4})\)/)?.[1] ?? 0) })
  }
  for (const n of nodes.values()) { n.degree = edges.filter(e => e.a === n.key || e.b === n.key).length; n.label = n.cite.replace(' and ', ' & ') }
  return { nodes, edges }
}

// A deterministic little force layout: same input, same picture.
function settle(ns, es, { W, H, byYear }) {
  const cats = CATEGORIES.filter(c => ns.some(n => n.cats.includes(c.id)))
  const cx = W / 2, cy = H / 2, rx = W * 0.26, ry = H * 0.25
  // Category anchors on an ellipse; in year mode they line up as horizontal bands of attraction only in y.
  const anchor = Object.fromEntries(cats.map((c, i) => {
    const t = -Math.PI / 2 + (i / cats.length) * 2 * Math.PI + Math.PI / cats.length
    return [c.id, byYear ? { x: cx, y: H * 0.18 + (i + 0.5) * (H * 0.64 / cats.length) } : { x: cx + rx * Math.cos(t), y: cy + ry * Math.sin(t) }]
  }))
  const years = [...new Set(ns.filter(n => n.year).map(n => n.year))].sort((a, b) => a - b)
  const yearX = y => years.length > 1 ? W * 0.1 + (years.indexOf(y) / (years.length - 1)) * W * 0.8 : cx
  let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const n of ns) {
    const t = n.cats.map(c => anchor[c]).filter(Boolean)
    n.x = (t.length ? t.reduce((s, a) => s + a.x, 0) / t.length : cx) + (rand() - 0.5) * 60
    n.y = (t.length ? t.reduce((s, a) => s + a.y, 0) / t.length : cy) + (rand() - 0.5) * 60
    if (byYear && n.year) n.x = yearX(n.year)
    n.vx = 0; n.vy = 0; n.r = 6 + 1.4 * Math.sqrt(n.degree); n.w = n.label.length * 6.4 + 16
  }
  const idx = new Map(ns.map(n => [n.key, n]))
  for (let it = 0, alpha = 1; it < 500; it++, alpha *= 0.992) {
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j], dx = b.x - a.x || 0.01, dy = b.y - a.y || 0.01, d2 = dx * dx + dy * dy, d = Math.sqrt(d2)
      const f = 2600 / d2; a.vx -= dx / d * f; a.vy -= dy / d * f; b.vx += dx / d * f; b.vy += dy / d * f
      // Labels sit under the shape: keep boxes from overlapping.
      const ox = (a.w + b.w) / 2 - Math.abs(dx), oy = 34 - Math.abs(dy)
      if (ox > 0 && oy > 0) { const push = Math.min(ox, oy * 2) * 0.12, sx = Math.sign(dx), sy = Math.sign(dy); if (oy < ox) { a.vy -= sy * push; b.vy += sy * push } else { a.vx -= sx * push; b.vx += sx * push } }
    }
    for (const e of es) {
      const a = idx.get(e.a), b = idx.get(e.b); if (!a || !b) continue
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 120) * 0.02
      a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f
    }
    for (const n of ns) {
      const t = n.cats.map(c => anchor[c]).filter(Boolean)
      if (t.length) { const tx = t.reduce((s, a) => s + a.x, 0) / t.length, ty = t.reduce((s, a) => s + a.y, 0) / t.length; n.vx += (tx - n.x) * 0.03; n.vy += (ty - n.y) * 0.03 }
      if (byYear && n.year) n.vx += (yearX(n.year) - n.x) * 0.25
      n.x += n.vx * alpha * 0.5; n.y += n.vy * alpha * 0.5; n.vx *= 0.6; n.vy *= 0.6
    }
  }
  return { years: years.map(y => ({ y, x: yearX(y) })) }
}

// A smooth outline around a set of points, padded: the convex hull of each point's padded circle, rounded.
function hullPath(pts, pad) {
  const cloud = pts.flatMap(p => Array.from({ length: 16 }, (_, k) => [p.x + Math.cos(k * Math.PI / 8) * (pad + p.extra), p.y + 8 + Math.sin(k * Math.PI / 8) * pad]))
  cloud.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower = [], upper = []
  for (const p of cloud) { while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop(); lower.push(p) }
  for (const p of cloud.slice().reverse()) { while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop(); upper.push(p) }
  const h = lower.slice(0, -1).concat(upper.slice(0, -1))
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  let d = `M${mid(h.at(-1), h[0]).join(',')}`
  for (let i = 0; i < h.length; i++) d += `Q${h[i].join(',')} ${mid(h[i], h[(i + 1) % h.length]).join(',')}`
  const by = f => h.reduce((m, p) => f(p) < f(m) ? p : m, h[0])
  return { d: d + 'Z', top: by(p => p[1]), bottom: by(p => -p[1]), left: by(p => p[0]), right: by(p => -p[0]) }
}

function makeGraph(el, opts = {}) {
  const { nodes, edges } = graphData()
  const W = () => el.clientWidth, H = () => el.clientHeight
  const state = { focus: opts.focus ?? null, depth: opts.depth ?? 0, byYear: !!opts.byYear, edgeOk: () => true, showOutside: true, scale: 1, tx: 0, ty: 0, hover: null, held: null, edgeHover: null, hullHover: null }
  el.classList.add('graph', 'flat', 'free')
  el.innerHTML = `<svg><g class="vp"><g class="hulls"></g><g class="axis"></g><g class="edges"></g><g class="gists"></g><g class="nodes"></g><g class="hull-labels"></g></g></svg><div class="tip" hidden></div>
    <div class="zoom" style="top:auto;bottom:10px"><button data-z="1.25" aria-label="Zoom in">+</button><button data-z="0.8" aria-label="Zoom out">−</button></div>`
  const svg = el.querySelector('svg'), vp = el.querySelector('.vp'), gH = el.querySelector('.hulls'), gA = el.querySelector('.axis'), gE = el.querySelector('.edges'), gG = el.querySelector('.gists'), gN = el.querySelector('.nodes'), gHL = el.querySelector('.hull-labels'), tip = el.querySelector('.tip')
  let vis = { nodes: [], edges: [] }, years = []

  function visible() {
    let es = edges.filter(e => state.edgeOk(e))
    let ns = [...nodes.values()].filter(n => state.showOutside || !n.ghost)
    const keys = new Set(ns.map(n => n.key)); es = es.filter(e => keys.has(e.a) && keys.has(e.b))
    if (state.focus && state.depth) {
      const near = new Set([state.focus])
      for (let d = 0; d < state.depth; d++) { const cur = new Set(near); for (const e of es) if (cur.has(e.a) || cur.has(e.b)) { near.add(e.a); near.add(e.b) } }
      ns = ns.filter(n => near.has(n.key)); es = es.filter(e => near.has(e.a) && near.has(e.b))
    }
    return { nodes: ns, edges: es }
  }
  const mk = (tag, cls) => { const x = document.createElementNS(SVGNS, tag); if (cls) x.setAttribute('class', cls); return x }

  // Each outline's label goes on whichever side (top, bottom, left, right) is clearest of paper labels and other outline labels.
  function drawHulls() {
    gH.innerHTML = ''; gHL.innerHTML = ''
    const boxes = vis.nodes.map(n => [n.x - n.w / 2, n.y - n.r - 4, n.x + n.w / 2, n.y + n.r + 18])
    const hit = (b, c) => Math.max(0, Math.min(b[2], c[2]) - Math.max(b[0], c[0])) * Math.max(0, Math.min(b[3], c[3]) - Math.max(b[1], c[1]))
    for (const c of CATEGORIES) {
      const members = vis.nodes.filter(n => n.cats.includes(c.id)); if (!members.length) continue
      const h = hullPath(members.map(n => ({ x: n.x, y: n.y, extra: Math.max(0, n.w / 2 - 22) })), 30)
      const path = mk('path', 'hull'); path.setAttribute('d', h.d); path.dataset.cat = c.id; gH.append(path)
      const lw = c.label.length * 6.6 + 16
      const spots = [[h.top[0] - lw / 2, h.top[1] - 6], [h.bottom[0] - lw / 2, h.bottom[1] + 16], [h.left[0] - lw - 6, h.left[1] + 4], [h.right[0] + 8, h.right[1] + 4]]
      const box = ([x, y]) => [x - 10, y - 12, x + lw, y + 4]
      const [x, y] = spots.reduce((best, s) => boxes.reduce((t, b) => t + hit(box(s), b), 0) < boxes.reduce((t, b) => t + hit(box(best), b), 0) ? s : best, spots[0])
      boxes.push(box([x, y]))
      const lab = mk('g', 'hull-label'); lab.dataset.cat = c.id
      lab.setAttribute('transform', `translate(${x + 8} ${y})`)
      lab.innerHTML = `<path d="${shapePath(SHAPES[c.id] ?? 'circle', 4.5)}" transform="translate(-6 -4)"/><text x="4" y="0">${esc(c.label)}</text>`
      lab.addEventListener('pointerenter', () => { state.hullHover = c.id; light() })
      lab.addEventListener('pointerleave', () => { state.hullHover = null; light() })
      gHL.append(lab)
    }
  }

  function render() {
    vis = visible()
    ;({ years } = settle(vis.nodes, vis.edges, { W: W(), H: H(), byYear: state.byYear }))
    gE.innerHTML = ''; gN.innerHTML = ''; gA.innerHTML = ''
    // Years along the top of the drawing, clear of the key at the bottom.
    const yTop = Math.min(...vis.nodes.map(n => n.y)) - 48, yBot = Math.max(...vis.nodes.map(n => n.y)) + 40
    if (state.byYear) for (const y of years) { const t = mk('text', 'year'); t.setAttribute('x', y.x); t.setAttribute('y', yTop); t.textContent = y.y; const l = mk('line', 'year-line'); l.setAttribute('x1', y.x); l.setAttribute('x2', y.x); l.setAttribute('y1', yTop + 8); l.setAttribute('y2', yBot); gA.append(l, t) }
    for (const e of vis.edges) {
      const path = mk('path', `edge${e.status === 'suggested' ? ' sugg' : ''}`), hit = mk('path', 'hit')
      hit.addEventListener('pointerenter', ev => { state.edgeHover = e; light(); showEdgeTip(e) })
      hit.addEventListener('pointerleave', () => { tip.hidden = true; state.edgeHover = null; light() })
      hit.addEventListener('click', () => opts.onEdge?.(e))
      e.el = path; e.hitEl = hit; gE.append(path, hit)
    }
    for (const n of vis.nodes) {
      const g = mk('g', `node${n.ghost ? ' ghost' : ''}${n.key === state.focus ? ' focus' : ''}`)
      const s = mk('path', 'shape'); s.setAttribute('d', shapePath(n.ghost ? 'circle' : SHAPES[n.cats[0]] ?? 'circle', n.r))
      if (!n.ghost && n.key !== state.focus) s.style.fillOpacity = LEVEL_FILL[n.level] ?? 0
      const t = mk('text'); t.textContent = n.label; t.setAttribute('dy', n.r + 13)
      g.append(s, t); gN.append(g); n.el = g
      g.addEventListener('pointerenter', () => { state.hover = n; light(); showNodeTip(n) })
      g.addEventListener('pointerleave', () => { tip.hidden = true; if (state.hover === n) { state.hover = null; light() } })
      g.addEventListener('pointerdown', ev => startDrag(ev, n))
      g.addEventListener('click', () => opts.onSelect?.(n))
    }
    fit(); draw(); light()
  }

  function light() {
    const h = state.hover ?? state.held, eh = state.edgeHover, hc = state.hullHover
    el.classList.toggle('hovering', !!(h || eh || hc))
    const near = new Set(h ? [h.key] : eh ? [eh.a, eh.b] : hc ? vis.nodes.filter(n => n.cats.includes(hc)).map(n => n.key) : [])
    const on = e => eh ? e === eh : hc ? near.has(e.a) && near.has(e.b) : !!h && (e.a === h.key || e.b === h.key)
    if (h) for (const e of vis.edges) if (on(e)) { near.add(e.a); near.add(e.b) }
    for (const n of vis.nodes) { n.el.classList.toggle('lit', near.has(n.key)); n.el.classList.toggle('dim', !!(h || eh || hc) && !near.has(n.key)); n.el.classList.toggle('held', state.held === n) }
    for (const e of vis.edges) { e.el.classList.toggle('lit', on(e)); e.el.classList.toggle('dim', !!(h || eh || hc) && !on(e)) }
    gH.querySelectorAll('.hull').forEach(p => p.classList.toggle('lit', p.dataset.cat === hc || (!!h && h.cats.includes(p.dataset.cat))))
    // The gist of each lit relation, written at the middle of its link.
    gG.innerHTML = ''
    const idx = new Map(vis.nodes.map(n => [n.key, n]))
    if (h) for (const e of vis.edges.filter(on)) {
      const a = idx.get(e.a), b = idx.get(e.b), [mx, my] = midOf(a, b), t = mk('text', 'gist')
      t.textContent = e.gist + (e.status === 'suggested' && !e.gist.endsWith('?') ? ' ?' : '')
      t.setAttribute('x', mx); t.setAttribute('y', my + 4); gG.append(t)
    }
  }
  function showEdgeTip(e) {
    const A = nodes.get(e.a), B = nodes.get(e.b), box = el.getBoundingClientRect()
    tip.innerHTML = `<div class="gist-h">${esc(e.gist)}</div><div class="quiet" style="margin:2px 0 6px">${A.cite} · ${B.cite}</div><div>${esc(e.says)}</div>
      <div class="quiet" style="margin-top:6px">${e.tags.length ? e.tags.map(esc).join(' · ') : 'no tags'}${e.status === 'suggested' ? ' · the agent’s guess, not checked against the papers' : ''}</div>`
    tip.style.left = `${box.width - 340}px`; tip.style.top = '10px'; tip.hidden = false
  }
  function showNodeTip(n) {
    const box = el.getBoundingClientRect(), L = LEVELS.find(l => l.id === n.level)
    const cats = n.cats.map(c => CATEGORIES.find(x => x.id === c)?.label).filter(Boolean)
    tip.innerHTML = n.ghost ? `<b>${n.cite}</b><div class="quiet">not in the library yet</div>` : `<b>${n.cite}</b><div style="margin-top:3px">${L?.words ?? ''}</div><div class="quiet">${n.depth === 'deep dive' ? 'worth a deep dive' : 'a skim is enough'}${cats.length ? ` · ${cats.join(' and ')}` : ''}</div>`
    tip.style.left = `${box.width - 290}px`; tip.style.top = '10px'; tip.hidden = false
  }
  const midOf = (a, b) => { const [mx, my] = [(a.x + b.x) / 2, (a.y + b.y) / 2], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1; return [mx - dy / d * d * 0.08, my + dx / d * d * 0.08] }
  const curve = (a, b) => { const [qx, qy] = midOf(a, b); return `M${a.x},${a.y}Q${2 * qx - (a.x + b.x) / 2},${2 * qy - (a.y + b.y) / 2} ${b.x},${b.y}` }

  function draw() {
    vp.setAttribute('transform', `translate(${state.tx} ${state.ty}) scale(${state.scale})`)
    const idx = new Map(vis.nodes.map(n => [n.key, n]))
    for (const e of vis.edges) { const d = curve(idx.get(e.a), idx.get(e.b)); e.el.setAttribute('d', d); e.hitEl.setAttribute('d', d) }
    for (const n of vis.nodes) n.el.setAttribute('transform', `translate(${n.x} ${n.y})`)
    drawHulls()
  }
  // Fit everything (labels and outlines included) into the box, never zooming past 1.
  function fit() {
    if (!vis.nodes.length) return
    const x0 = Math.min(...vis.nodes.map(n => n.x - n.w / 2)) - 40, x1 = Math.max(...vis.nodes.map(n => n.x + n.w / 2)) + 40
    const y0 = Math.min(...vis.nodes.map(n => n.y)) - 60, y1 = Math.max(...vis.nodes.map(n => n.y)) + 60
    const top = 56, bottom = 40
    state.scale = Math.min(1.1, W() / (x1 - x0), (H() - top - bottom) / (y1 - y0))
    state.tx = (W() - (x1 - x0) * state.scale) / 2 - x0 * state.scale
    state.ty = top + (H() - top - bottom - (y1 - y0) * state.scale) / 2 - y0 * state.scale
  }
  const toWorld = (cx, cy) => { const b = svg.getBoundingClientRect(); return [(cx - b.left - state.tx) / state.scale, (cy - b.top - state.ty) / state.scale] }
  function startDrag(ev, n) {
    ev.stopPropagation(); state.held = n; el.classList.add('dragging'); light()
    const move = e => { const [x, y] = toWorld(e.clientX, e.clientY); n.x = x; n.y = y; draw() }
    const up = () => { state.held = null; el.classList.remove('dragging'); light(); removeEventListener('pointermove', move); removeEventListener('pointerup', up) }
    addEventListener('pointermove', move); addEventListener('pointerup', up)
  }
  svg.addEventListener('pointerdown', ev => {
    const sx = ev.clientX - state.tx, sy = ev.clientY - state.ty; el.classList.add('dragging')
    const move = e => { state.tx = e.clientX - sx; state.ty = e.clientY - sy; draw() }
    const up = () => { el.classList.remove('dragging'); removeEventListener('pointermove', move); removeEventListener('pointerup', up) }
    addEventListener('pointermove', move); addEventListener('pointerup', up)
  })
  const zoomBy = (k, cx, cy) => {
    const b = svg.getBoundingClientRect(); cx ??= b.left + b.width / 2; cy ??= b.top + b.height / 2
    const [wx, wy] = toWorld(cx, cy); state.scale = Math.min(3, Math.max(0.35, state.scale * k))
    state.tx = cx - b.left - wx * state.scale; state.ty = cy - b.top - wy * state.scale; draw()
  }
  svg.addEventListener('wheel', ev => { ev.preventDefault(); zoomBy(Math.exp(-ev.deltaY * 0.0015), ev.clientX, ev.clientY) }, { passive: false })
  el.querySelectorAll('[data-z]').forEach(b => b.addEventListener('click', () => zoomBy(+b.dataset.z)))

  render()
  return { nodes, edges, state, update(patch) { Object.assign(state, patch); render() }, hold(key) { state.held = vis.nodes.find(n => n.key === key) ?? null; light() } }
}
