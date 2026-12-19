// The two things paper mode asks Claude for: a turn of the Feynman check-in, and a skim for a paper that has none.
// Both run the Claude Code CLI once, with no tools and no project context, and read back one JSON object.
import { spawn, execFileSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import fs from 'node:fs'
import { tutorBrief, libraryNotes } from './data.mjs'

const LEVEL_ORDER = ['heard', 'skimmed', 'result', 'method']
export const deeper = (a, b) => (LEVEL_ORDER.indexOf(b) > LEVEL_ORDER.indexOf(a) ? b : a)

export function askClaude(system, prompt, { model = process.env.PAPER_MODE_MODEL ?? 'sonnet', timeout = 180_000 } = {}) {
  if (process.env.PAPER_MODE_FAKE_AGENT) return Promise.resolve(JSON.parse(process.env.PAPER_MODE_FAKE_AGENT))
  return new Promise((resolve, reject) => {
    const args = ['-p', '--model', model, '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config',
      '--setting-sources', '', '--disallowedTools', 'Bash Edit Write Read Glob Grep WebFetch WebSearch Task NotebookEdit',
      '--system-prompt', system]
    const child = spawn(process.env.PAPER_MODE_CLAUDE ?? 'claude', args, { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = ''
    const timer = setTimeout(() => { child.kill(); reject(new Error('Claude took too long to answer.')) }, timeout)
    child.stdout.on('data', d => { out += d }); child.stderr.on('data', d => { err += d })
    child.on('error', e => { clearTimeout(timer); reject(e) })
    child.on('close', code => {
      clearTimeout(timer)
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 400)}`))
      try {
        const text = JSON.parse(out).result ?? ''
        resolve(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)))
      } catch (e) { reject(new Error(`Could not read Claude's answer: ${out.slice(0, 400)}`)) }
    })
    child.stdin.end(prompt)
  })
}

const levelsText = levels => levels.map(l => `- ${l.id}: "${l.words}". ${l.means}`).join('\n')

export const FEYNMAN_SYSTEM = `You are a colleague of Jordan's, a computational neuroscientist, sitting across the desk while he explains a paper back to you without it open: a Feynman check-in. Talk the way a good colleague talks, not the way a tutor marks.

How to answer:
- Conversational. Two to four short paragraphs of plain prose, first person, as if speaking. No headings, no bullet lists, no bold, no scores, no "Great job!". Use the field's own terms (subspace, firing rate, attractor) without glossing them.
- Start with what holds in what he said, specifically. Then raise at most three things that are missing or vague, each as a real question you would ask him ("what actually makes one bump shut the other down?"), and say where the paper or the explainer fills it.
- If he asked a question instead of explaining, answer it in two or three sentences and point to where it is shown.
- If his explanation holds at a deeper level than he is at now, say so plainly in one sentence at the end. Understanding only ever moves deeper; never mark him down.
- Ground everything in the paper material given. If the material does not say, say you are not sure rather than inventing.

Reply with one JSON object and nothing else:
{"reply": "<the paragraphs, separated by blank lines>", "gaps": [{"about": "<a few words>", "scene": <scene number in the explainer or null>, "step": <step number within that scene or null>, "where": "<e.g. Scene 3, Figure 1C>"}], "level": "<the level his latest explanation holds at>"}`

export function feynmanPrompt({ paper, levels, explainer, tutor, notes, messages }) {
  const scenes = explainer ? explainer.scenes.map((s, i) => `Scene ${i + 1}. ${s.title}\n${s.steps.map((st, j) => `  ${j + 1}. ${st.said.slice(0, 260)}`).join('\n')}`).join('\n\n') : '(no explainer for this paper)'
  return `PAPER: ${paper.cite}, "${paper.title}" (${paper.venue})

ABSTRACT:
${paper.abstract || '(none in the library)'}

LEVELS (in order; his current level is "${paper.state.level}", and the paper needs a ${paper.state.depth}):
${levelsText(levels)}

EXPLAINER SCENES (what each step says):
${scenes}

TUTOR BRIEF (what counts as a sufficient answer for each figure):
${tutor || '(none)'}

JORDAN'S OWN NOTES ON THE PAPER:
${notes || '(none)'}

THE CHECK-IN SO FAR:
${messages.map(m => `${m.who === 'you' ? 'Jordan' : 'You'}: ${m.text}`).join('\n\n')}

Answer Jordan's last message.`
}

export async function feynmanTurn(cfg, { paper, levels, explainer, messages }) {
  const prompt = feynmanPrompt({ paper, levels, explainer, tutor: explainer ? tutorBrief(cfg, explainer.stem) : '', notes: libraryNotes(cfg, paper.key), messages })
  const out = await askClaude(FEYNMAN_SYSTEM, prompt)
  const level = levels.some(l => l.id === out.level) ? deeper(paper.state.level, out.level) : paper.state.level
  return { reply: String(out.reply ?? ''), gaps: Array.isArray(out.gaps) ? out.gaps.slice(0, 3) : [], level }
}

export const SKIM_SYSTEM = `You write a skim of a scientific paper for Jordan, a computational neuroscientist: the question the paper asks and the answer it gives, each in one or two plain sentences in the field's own terms. No hype, no hedging boilerplate. If the text given does not let you say, say what is missing. Reply with one JSON object and nothing else: {"q": "<the question>", "a": "<the answer>"}`

export function pdfText(cfg, pdf, pages = 2) {
  try { return execFileSync('pdftotext', ['-l', String(pages), '-layout', path.join(cfg.library, pdf), '-'], { encoding: 'utf8', maxBuffer: 8e6 }).slice(0, 12000) } catch { return '' }
}

export async function writeSkim(cfg, paper) {
  const text = paper.pdf ? pdfText(cfg, paper.pdf) : ''
  const out = await askClaude(SKIM_SYSTEM, `PAPER: ${paper.cite}, "${paper.title}"\n\nABSTRACT:\n${paper.abstract || '(none)'}\n\nFIRST PAGES:\n${text || '(no PDF)'}`)
  return { q: String(out.q ?? ''), a: String(out.a ?? ''), from: paper.abstract ? 'the abstract and first pages, by the agent; not checked' : 'the first pages, by the agent; not checked', written: new Date().toISOString().slice(0, 10) }
}

export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d }
