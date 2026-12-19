// Paper mode's shared shell, carried over from the approved v3 mockup (Searchbase app/mockups/paper-mode/v3/shell.js):
// the rail, the top bar, the back bar, and small helpers. Data comes from the server (/api/data) instead of
// generated globals. Theme: ?theme=light|dark, otherwise the last choice, otherwise dark.
const params = new URLSearchParams(location.search)
const themeAsked = params.get('theme')
if (themeAsked) localStorage.setItem('pm-theme', themeAsked)
if ((themeAsked ?? localStorage.getItem('pm-theme')) === 'light') document.documentElement.classList.add('light')

const I = {
  library: '<path d="M4 4v16M9 4v16M14 5l4 15"/>',
  graph: '<circle cx="6" cy="7" r="2.3"/><circle cx="18" cy="6" r="2.3"/><circle cx="12" cy="18" r="2.3"/><path d="M8.2 7.6 15.8 6.4M7.2 9 11 16M17 8.1 13 16"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  left: '<path d="M19 12H5M11 6l-6 6 6 6"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', right: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  play: '<path d="m8 5 11 7-11 7z"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', open: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
}
const icon = (name, size = 15) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name] ?? ''}</svg>`
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const file = p => `/api/file?path=${encodeURIComponent(p)}`
const SHELVES = [{ id: 'inbox', label: 'Inbox' }, { id: 'toRead', label: 'To read' }, { id: 'skimming', label: 'Skim' }, { id: 'read', label: 'Read' }]

let DATA, byKey, OUTSIDE, RELATIONS, LEVELS, CATEGORIES
async function boot() {
  DATA = await (await fetch('/api/data')).json()
  if (DATA.error) throw new Error(DATA.error)
  byKey = Object.fromEntries(DATA.papers.map(p => [p.key, p]))
  RELATIONS = DATA.relations; OUTSIDE = RELATIONS.outside ?? {}; LEVELS = DATA.levels; CATEGORIES = DATA.categories
  return DATA
}
const citeOf = k => byKey[k]?.cite ?? OUTSIDE[k]?.cite ?? k
const relationsOf = key => RELATIONS.relations.filter(r => (r.a === key || r.b === key) && r.status !== 'dismissed')
const levelOf = id => LEVELS.find(l => l.id === id)
// Understanding in words, with four quiet marks for how far along the four depths it is (no scores, no letters).
const under = id => { const L = levelOf(id); if (!L) return ''; const i = LEVELS.indexOf(L)
  return `<span class="under"><span class="pips">${LEVELS.map((_, j) => `<span class="${j <= i ? 'on' : ''}"></span>`).join('')}</span>${L.words}</span>` }
const depthWords = p => p.state.depth === 'deep dive' ? 'worth a deep dive' : 'a skim is enough'
const shelfWord = p => SHELVES.find(s => s.id === p.shelf)?.label ?? 'no shelf'
const day = iso => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) : ''

function rail(active) {
  const a = (id, ic, label, href) => `<a class="${active === id ? 'on' : ''}" href="${href}">${icon(ic)}<span>${label}</span></a>`
  const light = document.documentElement.classList.contains('light')
  return `<aside class="rail">
    <div><a class="brand" href="library.html">${icon('graph', 22)} Paper mode</a><p class="label brand-sub">Biblio · Searchbase</p></div>
    <nav class="nav">
      ${a('library', 'library', 'Library', 'library.html')}
      ${a('graph', 'graph', 'Graph', 'graph.html')}
    </nav>
    <div class="rail-foot">
      <button class="pill" id="theme" type="button">${icon(light ? 'moon' : 'sun', 13)} ${light ? 'Dark' : 'Light'}</button>
      <div class="mock-flag">Reads your Biblio library, read-only. Categories, levels and relations start from the agent’s proposal until you change them.</div>
    </div>
  </aside>`
}
function wireRail() {
  document.getElementById('theme')?.addEventListener('click', () => {
    const next = document.documentElement.classList.contains('light') ? 'dark' : 'light'
    localStorage.setItem('pm-theme', next); const u = new URL(location.href); u.searchParams.delete('theme'); location.href = u
  })
}
const topBar = (title, sub, right = '') => `<header class="top"><h1>${title}</h1><span class="sub">${sub}</span><span class="spacer"></span>${right}</header>`
// A material view's one line of chrome: the way back, where you are, and at most one action.
const backBar = (where, to, right = '', back = 'Back to the paper') => `<div class="back"><a href="${to}">${icon('left', 14)} ${back}</a><span class="faint">·</span><span class="where">${where}</span><span class="spacer"></span>${right}</div>`
const card = (label, body, foot = '', right = '') => `<div class="card"><div class="card-head"><span class="label">${label}</span><span class="spacer"></span>${right}</div>${body}${foot ? `<div class="card-foot">${foot}</div>` : ''}</div>`
const tagChip = t => `<span class="rtag">${esc(t)}</span>`
const relRow = (r, from) => {
  const other = r.a === from ? r.b : r.a
  return `<div class="rel" data-rel="${r.id}"><div class="who"><b>${citeOf(r.a)}</b> and <b>${citeOf(r.b)}</b>${OUTSIDE[other] ? ' <span class="faint small">· not in the library</span>' : ''}</div>
    <div class="says">${esc(r.says)}</div>
    <div class="rtags">${r.tags.map(tagChip).join('')}${r.status === 'suggested' ? '<span class="sugg">suggested · keep?</span>' : ''}<span class="spacer"></span><button class="linkish" data-edit="${r.id}">Edit</button></div></div>`
}
// A small, safe Markdown reader for library notes and agent replies: paragraphs, headings, lists, bold, italic.
function md(text) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<i>$2</i>').replace(/`(.+?)`/g, '<span class="mono">$1</span>')
  const out = []; let list = null
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trimEnd(), li = line.match(/^\s*[-*]\s+(.*)/), h = line.match(/^(#{1,4})\s+(.*)/)
    if (li) { if (!list) { list = []; out.push(list) } list.push(inline(li[1])); continue }
    list = null
    if (h) out.push(`<p class="mdh">${inline(h[2])}</p>`)
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`)
  }
  return out.map(x => Array.isArray(x) ? `<ul>${x.map(i => `<li>${i}</li>`).join('')}</ul>` : x).join('')
}
async function post(url, data) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data ?? {}) })
  const j = await r.json(); if (!r.ok) throw new Error(j.error ?? r.statusText); return j
}
function failed(e) {
  document.getElementById('app').innerHTML = `<main class="main" style="grid-column:1/-1;padding:40px"><p class="label">Paper mode could not start</p><p style="margin-top:8px">${esc(e.message)}</p></main>`
}
