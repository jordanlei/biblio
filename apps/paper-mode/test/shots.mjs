#!/usr/bin/env node
// A scripted session of paper mode, with screenshots of the running app in dark and light (papers/pa.85).
// Starts its own copy of the server on a spare port with a throwaway state folder, so nothing it does (a pinned note,
// a real Feynman check-in through Claude) lands in your own paper-mode state.
//   node apps/paper-mode/test/shots.mjs [outDir]          (default apps/paper-mode/shots/)
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const out = path.resolve(process.argv[2] ?? path.join(app, 'shots')); fs.mkdirSync(out, { recursive: true })
const state = fs.mkdtempSync(path.join(os.tmpdir(), 'paper-mode-shots-'))
const PORT = 5297, B = `http://127.0.0.1:${PORT}`
const server = spawn(process.execPath, [path.join(app, 'server.mjs')], { env: { ...process.env, PORT: String(PORT), PAPER_MODE_STATE: state }, stdio: 'inherit' })
await new Promise(r => setTimeout(r, 800))
const K = 'cisekIntegratedNeuralProcesses2006'
const log = []
try {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
  page.on('pageerror', e => log.push(`page error: ${e.message}`))

  // The scripted session: pin a note on page 4, then explain Cisek back once, for real.
  await page.goto(`${B}/reader.html?key=${K}&page=4`)
  await page.fill('#note', 'Fig. 3A: both reach directions stay active in PMd until the colour cue, then only the chosen one does.')
  await page.click('#save'); await page.waitForSelector('.n:not(.other)')
  log.push('pinned a note on page 4: ' + (await page.locator('.n').first().innerText()).replace(/\s+/g, ' ').slice(0, 80))
  await page.goto(`${B}/feynman.html?key=${K}`)
  await page.fill('#say', 'With two targets, premotor cortex plans both reaches at once, as two bumps of activity, and they compete until one wins. The colour cue decides which. So the decision happens in the same place as the planning.')
  const t0 = Date.now(); await page.click('#send')
  await page.waitForSelector('.msg.sb .reply >> nth=1', { timeout: 240_000 }); await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 240_000 })
  log.push(`check-in reply in ${((Date.now() - t0) / 1000).toFixed(0)} s: ` + (await page.locator('.msg.sb .reply').last().innerText()).replace(/\s+/g, ' ').slice(0, 300))

  const shots = [
    ['library', '/library.html'],
    ['paper-cisek', `/paper.html?key=${K}`],
    ['paper-machens', '/paper.html?key=machensFunctionalButNot2010'],
    ['skim-cisek', `/skim.html?key=${K}`],
    ['explainer-figure', `/explainer.html?key=${K}&s=1&i=6`],
    ['explainer-widget', `/explainer.html?key=${K}&s=2&i=4`],
    ['feynman-cisek', `/feynman.html?key=${K}`],
    ['pdf-cisek', `/reader.html?key=${K}&page=4`],
    ['graph', '/graph.html'],
    ['graph-hover', `/graph.html?hover=${K}`],
    ['graph-by-year', '/graph.html?year=1'],
    ['graph-around-cisek', `/graph.html?local=${K}&depth=2`],
  ]
  for (const theme of ['dark', 'light']) for (const [name, url] of shots) {
    await page.goto(`${B}${url}${url.includes('?') ? '&' : '?'}theme=${theme}`)
    await page.waitForLoadState('networkidle'); await page.waitForTimeout(name.startsWith('explainer-widget') ? 900 : 300)
    if (name === 'feynman-cisek') await page.evaluate(() => { document.querySelector('.scroll').scrollTop = 1e6 })
    const file = path.join(out, `${name}-${theme}.png`); await page.screenshot({ path: file })
    log.push(`shot ${path.basename(file)}`)
  }
  await browser.close()
} finally {
  server.kill(); fs.rmSync(state, { recursive: true, force: true })
}
console.log(log.join('\n'))
fs.writeFileSync(path.join(out, 'session.log'), log.join('\n') + '\n')
