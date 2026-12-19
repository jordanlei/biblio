// Paper mode's data: the Biblio library (read-only), the explainers in Searchbase (read-only), the seed proposal
// shipped with the app, and what paper mode itself saves (check-ins, pinned notes, relation edits) in its state folder.
// Nothing here writes to the library folder: where paper mode's own data should live for good
// (<library>/searchbase/, per Searchbase's projects/papers/results/2026-12-18-paper-mode-data.md) is Jordan's call.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
export const appDir = path.resolve(here, '..')

export function config(env = process.env) {
  const searchbase = path.resolve(env.SEARCHBASE_ROOT ?? path.join(appDir, '../../../searchbase'))
  let library = env.BIBLIO_LIBRARY
  if (!library) {
    try { library = JSON.parse(fs.readFileSync(path.join(searchbase, 'sources.json'), 'utf8')).biblio_root } catch {}
  }
  if (!library) throw new Error('No library folder: set BIBLIO_LIBRARY, or keep Searchbase beside Biblio.')
  let assets = env.SEARCHBASE_ASSETS
  if (!assets) { try { assets = JSON.parse(fs.readFileSync(path.join(searchbase, 'sources.json'), 'utf8')).assets_root } catch {} }
  const state = path.resolve(env.PAPER_MODE_STATE ?? path.join(appDir, '.state'))
  const cache = path.resolve(env.PAPER_MODE_CACHE ?? path.join(os.tmpdir(), 'paper-mode-cache'))
  return { library, searchbase, assets, state, cache }
}

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return fallback } }
const writeJson = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value, null, 1) + '\n') }

export function citeOf(family, year) {
  return family.length > 2 ? `${family[0]} et al. (${year})` : family.length === 2 ? `${family[0]} and ${family[1]} (${year})` : `${family[0] ?? '?'} (${year})`
}

// An explainer names its paper with "Biblio: @[key]", or (older ones) is matched by first author and year in its file name.
export function parseExplainer(text, file) {
  const stem = path.basename(file).replace('.steps.md', '')
  const scenes = text.split(/^## Scene /m).slice(1).map(chunk => {
    const [head, ...rest] = chunk.split('\n')
    const steps = rest.filter(l => l.startsWith('| ') && !l.startsWith('| Said') && !l.startsWith('| ---')).map(l => {
      const cells = l.slice(2, -2).split(' | ')
      let block = {}; try { block = JSON.parse(cells[1].replace(/^`|`$/g, '')) } catch {}
      return { said: cells[0], block, see: cells[2] ?? '' }
    })
    return { title: head.replace(/^\d+\.\s*/, ''), steps }
  })
  const intro = text.split('\n').find(l => l && !l.startsWith('#')) ?? ''
  const minutes = intro.match(/about (\d+) minutes/)?.[1]
  return { stem, file, key: text.match(/@\[([A-Za-z0-9]+)\]/)?.[1], question: intro.split('?')[0] + '?', minutes: minutes ? +minutes : null, scenes }
}

export function explainers(cfg) {
  const dir = path.join(cfg.searchbase, 'explainers')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir).filter(f => f.endsWith('.steps.md'))
    .map(f => parseExplainer(fs.readFileSync(path.join(dir, f), 'utf8'), `explainers/${f}`))
}

export function tutorBrief(cfg, stem) {
  try { return fs.readFileSync(path.join(cfg.searchbase, 'explainers', `${stem}.tutor.md`), 'utf8') } catch { return '' }
}

export function libraryNotes(cfg, key) {
  try { return fs.readFileSync(path.join(cfg.library, 'notes', `${key}.md`), 'utf8').replace(/^---[\s\S]*?---\n/, '') } catch { return '' }
}

export function seed() {
  return { papers: readJson(path.join(appDir, 'seed/papers.json'), { papers: {}, categories: [], levels: [] }),
    relations: readJson(path.join(appDir, 'seed/relations.json'), { relations: [], outside: {} }) }
}

// A paper's own state: the seed proposal, then whatever paper mode has saved for it.
export const paperStateFile = (cfg, key) => path.join(cfg.state, 'papers', `${key}.json`)
export function paperState(cfg, key, s = seed()) {
  const base = s.papers.papers[key] ?? {}
  const saved = readJson(paperStateFile(cfg, key), {})
  return { cats: [], tags: [], depth: 'skim', level: 'heard', history: [], notes: [], ...base, ...saved }
}
export function savePaperState(cfg, key, patch) {
  const file = paperStateFile(cfg, key), saved = readJson(file, {})
  writeJson(file, { ...saved, ...patch, paper: key, updated: new Date().toISOString() })
}

export function relations(cfg, s = seed()) {
  const saved = readJson(path.join(cfg.state, 'relations.json'), null)
  return saved ?? { ...s.relations, fromSeed: true }
}
export function saveRelations(cfg, data) { const { fromSeed, ...rest } = data; writeJson(path.join(cfg.state, 'relations.json'), rest) }

export function loadLibrary(cfg) {
  const entries = readJson(path.join(cfg.library, 'library.json'), null)
  if (!Array.isArray(entries)) throw new Error(`Could not read library.json in ${cfg.library}`)
  const { collections = [] } = readJson(path.join(cfg.library, 'biblio.json'), {})
  const folderName = Object.fromEntries(collections.map(c => [c.id, c.name]))
  const exps = explainers(cfg), s = seed()
  const papers = entries.map(p => {
    const b = p.custom?.biblio ?? {}
    const family = (p.author ?? []).map(a => a.family ?? a.literal ?? '')
    const year = p.issued?.['date-parts']?.[0]?.[0]
    const stem = `${(family[0] ?? '').toLowerCase()}${year}`
    const exp = exps.find(e => e.key === p.id) ?? exps.find(e => !e.key && e.stem === stem) ?? exps.find(e => e.stem === stem)
    const pdf = b.pdf && fs.existsSync(path.join(cfg.library, b.pdf)) ? b.pdf : null
    return {
      key: p.id, cite: citeOf(family, year), title: p.title, authors: family, year, venue: p['container-title'] ?? '', doi: p.DOI ?? null,
      tags: b.tags ?? [], folders: (b.collections ?? []).map(id => folderName[id]).filter(Boolean),
      shelf: b.readingStatus ?? (b.inbox ? 'inbox' : null), addedAt: b.addedAt ?? null, saved: b.savedBecause ?? '',
      abstract: (p.abstract ?? '').replace(/<[^>]+>/g, '').trim(), pdf,
      hasNotes: fs.existsSync(path.join(cfg.library, 'notes', `${p.id}.md`)),
      explainer: exp ? { stem: exp.stem, file: exp.file, scenes: exp.scenes.length, steps: exp.scenes.reduce((n, x) => n + x.steps.length, 0),
        minutes: exp.minutes, question: exp.question, thumb: exp.scenes[0]?.steps[0]?.block?.path ?? null } : null,
      state: paperState(cfg, p.id, s),
    }
  })
  return { papers, categories: s.papers.categories, levels: s.papers.levels, seedNote: s.papers.source }
}

export function findPaper(cfg, key) {
  return loadLibrary(cfg).papers.find(p => p.key === key) ?? null
}
