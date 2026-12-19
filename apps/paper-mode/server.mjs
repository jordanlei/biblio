#!/usr/bin/env node
// Paper mode: a small local app for understanding papers in the Biblio library (Searchbase task papers/pa.85).
//   npm run paper-mode            (from the Biblio repository; opens on http://localhost:5296)
// Reads the library folder (BIBLIO_LIBRARY, or biblio_root in ../searchbase/sources.json) and Searchbase's
// explainers, read-only. What paper mode saves (check-ins, pinned notes, relation edits) goes to apps/paper-mode/.state/.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { config, loadLibrary, relations, saveRelations, savePaperState, paperState, explainers, libraryNotes, appDir } from './lib/data.mjs'
import { feynmanTurn, writeSkim, deeper, ensureDir } from './lib/agent.mjs'

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.pdf': 'application/pdf' }

export function createServer(cfg = config()) {
  const send = (res, code, body, type = 'application/json') => {
    res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
    res.end(type === 'application/json' ? JSON.stringify(body) : body)
  }
  const sendFile = (res, file) => {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'not found' })
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' })
    fs.createReadStream(file).pipe(res)
  }
  const body = req => new Promise(resolve => { let s = ''; req.on('data', d => { s += d }); req.on('end', () => { try { resolve(JSON.parse(s || '{}')) } catch { resolve({}) } }) })
  const inside = (root, rel) => { const f = path.resolve(root, rel); return f.startsWith(path.resolve(root) + path.sep) ? f : null }
  const paperOf = key => loadLibrary(cfg).papers.find(p => p.key === key)
  const explainerOf = paper => paper?.explainer ? explainers(cfg).find(e => e.file === paper.explainer.file) : null

  function pdfPages(paper) {
    const out = execFileSync('pdfinfo', [path.join(cfg.library, paper.pdf)], { encoding: 'utf8' })
    return +(out.match(/Pages:\s+(\d+)/)?.[1] ?? 0)
  }
  function pdfPage(paper, n) {
    const dir = ensureDir(path.join(cfg.cache, paper.key)), file = path.join(dir, `page-${n}.png`)
    if (!fs.existsSync(file)) execFileSync('pdftoppm', ['-r', '130', '-f', String(n), '-l', String(n), '-png', '-singlefile', path.join(cfg.library, paper.pdf), file.replace(/\.png$/, '')])
    return file
  }

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), p = decodeURIComponent(url.pathname)
    try {
      if (p === '/') { res.writeHead(302, { location: '/library.html' }); return res.end() }
      if (p === '/api/data') {
        const lib = loadLibrary(cfg)
        return send(res, 200, { ...lib, relations: relations(cfg) })
      }
      let m
      if ((m = p.match(/^\/api\/explainer\/([\w-]+)$/))) {
        const e = explainerOf(paperOf(m[1])); return e ? send(res, 200, e) : send(res, 404, { error: 'no explainer' })
      }
      if ((m = p.match(/^\/api\/notes\/([\w-]+)$/))) return send(res, 200, { text: libraryNotes(cfg, m[1]) })
      if ((m = p.match(/^\/api\/pdf\/([\w-]+)\/info$/))) {
        const paper = paperOf(m[1]); if (!paper?.pdf) return send(res, 404, { error: 'no PDF' })
        return send(res, 200, { pages: pdfPages(paper) })
      }
      if ((m = p.match(/^\/api\/pdf\/([\w-]+)\/page\/(\d+)\.png$/))) {
        const paper = paperOf(m[1]); if (!paper?.pdf) return send(res, 404, { error: 'no PDF' })
        return sendFile(res, pdfPage(paper, +m[2]))
      }
      if ((m = p.match(/^\/api\/pdf\/([\w-]+)\.pdf$/))) {
        const paper = paperOf(m[1]); if (!paper?.pdf) return send(res, 404, { error: 'no PDF' })
        return sendFile(res, path.join(cfg.library, paper.pdf))
      }
      // Searchbase files an explainer shows: its figure crops and its widgets. Nothing else in Searchbase is served.
      if (p === '/api/file') {
        const rel = url.searchParams.get('path') ?? ''
        if (rel.startsWith('drive:') && cfg.assets) { const f = inside(cfg.assets, rel.slice(6)); return f ? sendFile(res, f) : send(res, 403, {}) }
        const norm = path.posix.normalize(rel) // check the resolved path, so ../ cannot leave the allowed folders
        if (/^explainers\/images\//.test(norm) || /^projects\/[\w-]+\/views\/[\w-]+\.html$/.test(norm)) {
          const f = inside(cfg.searchbase, norm); return f ? sendFile(res, f) : send(res, 403, {})
        }
        return send(res, 403, { error: 'not served' })
      }
      if (req.method === 'POST' && (m = p.match(/^\/api\/paper\/([\w-]+)\/(\w+)$/))) {
        const paper = paperOf(m[1]); if (!paper) return send(res, 404, { error: 'no such paper' })
        const b = await body(req), st = paper.state, action = m[2]
        if (action === 'note') {
          const note = { id: `n${Date.now()}`, page: +b.page || null, box: b.box ?? null, text: String(b.text ?? '').trim(), added: new Date().toISOString() }
          if (!note.text) return send(res, 400, { error: 'empty note' })
          savePaperState(cfg, paper.key, { notes: [...(st.notes ?? []), note] }); return send(res, 200, note)
        }
        if (action === 'level') {
          const history = [...(st.history ?? []), { level: b.level, on: new Date().toISOString(), how: b.how ?? 'you said so' }]
          savePaperState(cfg, paper.key, { level: b.level, history }); return send(res, 200, { level: b.level })
        }
        if (action === 'skim') {
          const skim = await writeSkim(cfg, paper); savePaperState(cfg, paper.key, { skim }); return send(res, 200, skim)
        }
        if (action === 'feynman') {
          const lib = loadLibrary(cfg), messages = (b.messages ?? []).filter(x => x.text)
          const turn = await feynmanTurn(cfg, { paper, levels: lib.levels, explainer: explainerOf(paper), messages })
          const last = messages.filter(x => x.who === 'you').at(-1)?.text ?? ''
          const entry = { on: new Date().toISOString(), how: 'feynman', explanation: last, reply: turn.reply, gaps: turn.gaps, from: st.level, level: turn.level }
          const level = deeper(st.level, turn.level)
          savePaperState(cfg, paper.key, { level, history: [...(st.history ?? []), entry] })
          return send(res, 200, { ...turn, moved: level !== st.level ? { from: st.level, to: level } : null })
        }
        return send(res, 404, { error: 'unknown action' })
      }
      if (req.method === 'POST' && (m = p.match(/^\/api\/relations\/([\w-]+)$/))) {
        const b = await body(req), data = relations(cfg), r = data.relations.find(x => x.id === m[1])
        if (!r) return send(res, 404, { error: 'no such relation' })
        if (typeof b.says === 'string') r.says = b.says.trim()
        if (typeof b.gist === 'string') r.gist = b.gist.trim()
        if (Array.isArray(b.tags)) r.tags = b.tags.map(t => String(t).trim()).filter(Boolean)
        if (b.status) r.status = b.status
        r.edited = new Date().toISOString()
        saveRelations(cfg, data); return send(res, 200, r)
      }
      const f = inside(path.join(appDir, 'public'), p.slice(1))
      return f ? sendFile(res, f) : send(res, 404, { error: 'not found' })
    } catch (e) {
      return send(res, 500, { error: e.message })
    }
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = +(process.env.PORT ?? 5296), cfg = config()
  createServer(cfg).listen(port, '127.0.0.1', () => {
    console.log(`Paper mode on http://localhost:${port}\n  library: ${cfg.library}\n  explainers: ${path.join(cfg.searchbase, 'explainers')}\n  saves to: ${cfg.state}`)
  })
}
