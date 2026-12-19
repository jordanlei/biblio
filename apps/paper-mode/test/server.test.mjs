// Paper mode's server against the real library, read-only, with a throwaway state folder and a stand-in for Claude.
//   npm run test:paper-mode
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createServer } from '../server.mjs'
import { config, parseExplainer } from '../lib/data.mjs'

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-mode-test-'))
const cfg = { ...config(), state }
let server, B
const K = 'cisekIntegratedNeuralProcesses2006'
const get = async p => (await fetch(B + p)).json()
const post = async (p, body) => { const r = await fetch(B + p, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, body: await r.json() } }

before(async () => { server = createServer(cfg); await new Promise(r => server.listen(0, '127.0.0.1', r)); B = `http://127.0.0.1:${server.address().port}` })
after(() => { server.close(); fs.rmSync(state, { recursive: true, force: true }); delete process.env.PAPER_MODE_FAKE_AGENT })

test('reads every library paper, with its explainer and seed state', async () => {
  const d = await get('/api/data')
  assert.ok(d.papers.length >= 10)
  const c = d.papers.find(p => p.key === K)
  assert.equal(c.cite, 'Cisek (2006)')
  assert.equal(c.explainer.scenes, 9)
  assert.ok(c.state.skim.q.length > 10)
  assert.ok(d.relations.relations.length > 0)
})

test('renders a PDF page and serves only explainer files from Searchbase', async () => {
  assert.ok((await get(`/api/pdf/${K}/info`)).pages > 1)
  const png = await fetch(`${B}/api/pdf/${K}/page/1.png`)
  assert.equal(png.headers.get('content-type'), 'image/png')
  assert.equal((await fetch(`${B}/api/file?path=sources.json`)).status, 403)
  assert.equal((await fetch(`${B}/api/file?path=explainers/images/../../sources.json`)).status, 403)
})

test('pins a note and edits a relation into the state folder, not the library', async () => {
  assert.equal((await post(`/api/paper/${K}/note`, { page: 4, text: 'Fig. 3A' })).status, 200)
  const r = await post('/api/relations/r1', { says: 'edited', tags: ['builds on', ' '], status: 'kept' })
  assert.deepEqual(r.body.tags, ['builds on'])
  assert.ok(fs.existsSync(path.join(state, 'relations.json')))
  const c = (await get('/api/data')).papers.find(p => p.key === K)
  assert.equal(c.state.notes[0].text, 'Fig. 3A')
})

test('a check-in only ever moves a paper deeper', async () => {
  const before = (await get('/api/data')).papers.find(p => p.key === K).state.level
  process.env.PAPER_MODE_FAKE_AGENT = JSON.stringify({ reply: 'That holds.', gaps: [], level: 'heard' })
  const down = await post(`/api/paper/${K}/feynman`, { messages: [{ who: 'you', text: 'Two bumps compete.' }] })
  assert.equal(down.body.moved, null)
  process.env.PAPER_MODE_FAKE_AGENT = JSON.stringify({ reply: 'Yes.', gaps: [{ about: 'x', scene: 3, step: 1 }], level: 'method' })
  const up = await post(`/api/paper/${K}/feynman`, { messages: [{ who: 'you', text: 'The sigmoid…' }] })
  assert.deepEqual(up.body.moved, { from: before, to: 'method' })
  const c = (await get('/api/data')).papers.find(p => p.key === K)
  assert.equal(c.state.history.filter(h => h.how === 'feynman').length, 2)
})

test('parses an explainer table', () => {
  const e = parseExplainer('# Steps\n\nWhy? 1 scene, about 3 minutes. Biblio: @[abc2020].\n\n## Scene 1. Start\n\n| Said | Block | See |\n| --- | --- | --- |\n| Hello. | `{"path": "x.png"}` | it |\n', 'explainers/abc2020.steps.md')
  assert.equal(e.key, 'abc2020'); assert.equal(e.minutes, 3); assert.equal(e.scenes[0].steps[0].block.path, 'x.png')
})
