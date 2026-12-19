#!/usr/bin/env node
// biblio-local: read and write a Biblio library folder on this computer, using Biblio's own
// format code (packages/core), so the format stays Biblio's.
//
//   node scripts/local/biblio-local.mjs --library <folder> list [--json]
//   node scripts/local/biblio-local.mjs --library <folder> find <words> [--json]
//   node scripts/local/biblio-local.mjs --library <folder> add --title … --authors "Family, Given; …"
//        --year 2016 [--doi …] [--container …] [--url …] [--key …] [--tags a,b] --saved-because "…"
//   node scripts/local/biblio-local.mjs --library <folder> note "<text>" [--title "From Searchbase"]
//
// The folder can also come from BIBLIO_LIBRARY. Writes follow docs/LIBRARY_FORMAT.md's rules
// for writers, plus one rule of its own:
//   - It never creates a file. The web Biblio only sees Drive files it made itself, so a new
//     paper is a new entry in library.json and a note is appended to an existing research note.
//   - It writes in place, and only if the file is byte-for-byte what it read.
//   - It refuses when Biblio's own reader and writer would change anything already in the file
//     (an unknown field would otherwise be dropped).
//   - It never shrinks library.json, so it never needs a backup file.
//   - It refuses while a recent conflict copy (<name>.conflict-<time>) of the file is present.
//   - In a Google Drive folder, the file's Drive item id must be the same after the write.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { core } from "./core.mjs";

export const CONFLICT_WINDOW_HOURS = 24;
const DRIVE_ID_ATTR = "com.google.drivefs.item-id#S";

export class RefusedError extends Error {}

// --- Reading ----------------------------------------------------------------------------------

export function readLibrary(root) {
  const libraryPath = path.join(root, core.LIBRARY_PATHS.library);
  if (!fs.existsSync(libraryPath)) throw new RefusedError(`No library.json in ${root}.`);
  const manifestPath = path.join(root, core.LIBRARY_PATHS.manifest);
  const manifestText = fs.existsSync(manifestPath) ? fs.readFileSync(manifestPath, "utf8") : null;
  const libraryText = fs.readFileSync(libraryPath, "utf8");
  const parsed = core.parseLibrary(manifestText, libraryText, new Date(0).toISOString());
  return { root, libraryPath, libraryText, ...parsed };
}

const year = (p) => p.issued?.year ?? "";
const firstAuthor = (p) => p.authors?.[0]?.family ?? p.authors?.[0]?.literal ?? "";

export function summary(p) {
  return { key: p.citationKey, year: year(p), author: firstAuthor(p), authors: p.authors.length, title: p.title, doi: p.doi, savedBecause: p.savedBecause };
}

export function listPapers(library) {
  return [...library.papers].sort((a, b) => a.citationKey.localeCompare(b.citationKey)).map(summary);
}

export function findPapers(library, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return listPapers(library).filter((p) => {
    const hay = [p.key, p.year, p.title, p.doi, ...library.papers.find((x) => x.citationKey === p.key).authors.map((a) => `${a.family ?? ""} ${a.given ?? ""} ${a.literal ?? ""}`)]
      .join(" ")
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// --- Writing ----------------------------------------------------------------------------------

function driveItemId(file) {
  try {
    return execFileSync("xattr", ["-p", DRIVE_ID_ATTR, file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/** Conflict copies of `file` (e.g. library.conflict-2026-10-19T18-19-22-740Z.json), with their times. */
export function conflictCopies(file) {
  const dir = path.dirname(file);
  const { name, ext } = path.parse(file);
  return fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(`${name}.conflict-`) && f.endsWith(ext))
    .map((f) => {
      const stamp = f.slice(`${name}.conflict-`.length, f.length - ext.length);
      const iso = stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z$/, "T$1:$2:$3.$4Z");
      const time = Date.parse(iso);
      return { file: f, time: Number.isNaN(time) ? fs.statSync(path.join(dir, f)).mtimeMs : time };
    });
}

/**
 * Replace an existing file's contents in place, only if it is unchanged since `expected` was read.
 * Never creates a file; refuses while a recent conflict copy exists; checks the Drive item id.
 */
export function writeInPlace(file, expected, next, { now = Date.now() } = {}) {
  if (!fs.existsSync(file)) throw new RefusedError(`${path.basename(file)} does not exist, and this tool never creates files.`);
  const recent = conflictCopies(file).filter((c) => now - c.time < CONFLICT_WINDOW_HOURS * 3600e3);
  if (recent.length) throw new RefusedError(`A recent conflict copy is present (${recent.map((c) => c.file).join(", ")}). Resolve it in the web Biblio first.`);
  if (fs.readFileSync(file, "utf8") !== expected) throw new RefusedError(`${path.basename(file)} changed since it was read. Run the command again.`);
  if (next === expected) return { changed: false };
  const idBefore = driveItemId(file);
  const fd = fs.openSync(file, "r+");
  try {
    const bytes = Buffer.from(next, "utf8");
    fs.ftruncateSync(fd, 0);
    fs.writeSync(fd, bytes, 0, bytes.length, 0);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const idAfter = driveItemId(file);
  if (idBefore !== idAfter) {
    throw new RefusedError(`Drive item id of ${path.basename(file)} changed (${idBefore} → ${idAfter}); the web Biblio may no longer see it. Stop and check the library.`);
  }
  return { changed: true, driveItemId: idAfter };
}

const canonical = (value) =>
  Array.isArray(value) ? value.map(canonical) : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])])) : value;
const sameJson = (a, b) => JSON.stringify(canonical(JSON.parse(a))) === JSON.stringify(canonical(JSON.parse(b)));

function serialize(library, papers) {
  const paths = (p) => library.paths.get(p.id) ?? {};
  return core.serializeLibrary(papers, library.folders, paths).library;
}

/** Parse a candidate's author string: "Elsayed, Gamaleldin F.; Cunningham, John P." */
export function parseAuthors(text = "") {
  return text
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [family, given] = s.split(",").map((x) => x.trim());
      return given ? { family, given } : { literal: family };
    });
}

export function addPaper(root, candidate, { now = new Date().toISOString() } = {}) {
  if (!candidate.title?.trim()) throw new RefusedError("A paper needs a title.");
  if (!candidate.savedBecause?.trim()) throw new RefusedError("Say why the paper is saved (--saved-because), naming the step.");
  const library = readLibrary(root);
  if (!sameJson(serialize(library, library.papers), library.libraryText)) {
    throw new RefusedError("Biblio's format code would change papers already in library.json (an unknown field?). Refusing to write.");
  }
  const existing = core.findExistingPaper(candidate, library.papers);
  if (existing.paper) return { added: false, paper: summary(existing.paper), reason: existing.reason };
  const paper = core.buildPaper(
    { source: "manual", inbox: true, ...candidate },
    { id: randomUUID(), existingKeys: library.papers.map((p) => p.citationKey), now }
  );
  const papers = [...library.papers, paper];
  const next = serialize(library, papers);
  if (JSON.parse(next).length <= library.papers.length) throw new RefusedError("The new library.json would not be larger. Refusing to write.");
  writeInPlace(library.libraryPath, library.libraryText, next);
  return { added: true, paper: summary(paper) };
}

/** The research note with this title (from its header, else its first heading, else its file name). */
export function findResearchNote(root, title) {
  const dir = path.join(root, core.LIBRARY_PATHS.notesDir);
  if (!fs.existsSync(dir)) return null;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".md") && !f.includes(".conflict-"))) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    if (/^---\r?\n(?:.*\r?\n)*?key:/.test(text)) continue; // a paper's own note
    if (core.parseResearchNoteMarkdown(text, f).title === title) return { file: path.join(dir, f), text };
  }
  return null;
}

export function appendNote(root, text, { title = "From Searchbase", date = new Date().toISOString().slice(0, 10) } = {}) {
  if (!text?.trim()) throw new RefusedError("The note is empty.");
  const note = findResearchNote(root, title);
  if (!note) throw new RefusedError(`No research note titled "${title}". Make it once in the web Biblio; this tool never creates files.`);
  const keys = core.extractCitationLinks(text);
  const known = new Set(readLibrary(root).papers.map((p) => p.citationKey));
  const missing = keys.filter((k) => !known.has(k));
  if (missing.length) throw new RefusedError(`Not in the library: ${missing.map((k) => `@[${k}]`).join(", ")}. Add the paper first.`);
  const line = `- ${date}: ${text.trim().replace(/\s*\n\s*/g, " ")}\n`;
  const next = `${note.text}${note.text.endsWith("\n") || !note.text ? "" : "\n"}${line}`;
  writeInPlace(note.file, note.text, next);
  return { note: path.basename(note.file), line: line.trim(), cites: keys };
}

// --- Command line -----------------------------------------------------------------------------

function parseArgs(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--json") flags.json = true;
    else if (a.startsWith("--")) flags[a.slice(2)] = argv[++i];
    else rest.push(a);
  }
  return { flags, rest };
}

function candidateFrom(flags) {
  const c = {
    title: flags.title,
    authors: parseAuthors(flags.authors),
    issued: flags.year ? { year: Number(flags.year) } : undefined,
    containerTitle: flags.container,
    doi: flags.doi,
    url: flags.url,
    citationKey: flags.key,
    tags: flags.tags ? flags.tags.split(",").map((t) => t.trim()).filter(Boolean) : undefined,
    savedBecause: flags["saved-because"]
  };
  return Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined));
}

export function run(argv, out = console.log) {
  const { flags, rest } = parseArgs(argv);
  const [command, ...words] = rest;
  const root = flags.library ?? process.env.BIBLIO_LIBRARY;
  if (!root) throw new RefusedError("Say where the library is: --library <folder> or BIBLIO_LIBRARY.");
  const show = (rows) => (flags.json ? out(JSON.stringify(rows, null, 2)) : rows.forEach((p) => out(`@[${p.key}]  ${p.author} ${p.year}  ${p.title}`)));
  switch (command) {
    case "list":
      return show(listPapers(readLibrary(root)));
    case "find":
      return show(findPapers(readLibrary(root), words.join(" ")));
    case "add": {
      const result = addPaper(root, candidateFrom(flags));
      return out(flags.json ? JSON.stringify(result, null, 2) : `${result.added ? "Added" : `Already in the library (${result.reason})`}: @[${result.paper.key}]`);
    }
    case "note": {
      const result = appendNote(root, words.join(" "), flags.title ? { title: flags.title } : {});
      return out(flags.json ? JSON.stringify(result, null, 2) : `Added to ${result.note}: ${result.line}`);
    }
    default:
      throw new RefusedError("Commands: list, find <words>, add --title … --saved-because …, note <text>.");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    run(process.argv.slice(2));
  } catch (error) {
    console.error(`biblio-local: ${error.message}`);
    process.exit(error instanceof RefusedError ? 2 : 1);
  }
}
