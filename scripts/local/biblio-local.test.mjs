// Tests for the local Biblio writer, on a copy of the fixture library.
// Run: node --test scripts/local/biblio-local.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { RefusedError, addPaper, appendNote, findPapers, listPapers, readLibrary, run, writeInPlace } from "./biblio-local.mjs";

const FIXTURE = new URL("./fixture/", import.meta.url).pathname;
const ELSAYED = {
  title: "Reorganization between preparatory and movement population responses in motor cortex",
  authors: [
    { family: "Elsayed", given: "Gamaleldin F." },
    { family: "Lara", given: "Antonio H." },
    { family: "Cunningham", given: "John P." }
  ],
  issued: { year: 2016 },
  containerTitle: "Nature Communications",
  doi: "10.1038/ncomms13239",
  savedBecause: "Cited by the Elsayed explainer (personal/p.68)"
};

function copy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "biblio-local-"));
  fs.cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
const files = (dir) => fs.readdirSync(dir, { recursive: true }).sort();

test("list and find read the library through Biblio's format code", () => {
  const lib = readLibrary(copy());
  assert.deepEqual(listPapers(lib).map((p) => p.key), ["churchlandNeuralPopulationDynamics2012"]);
  assert.equal(findPapers(lib, "cunningham 2012").length, 1);
  assert.equal(findPapers(lib, "elsayed").length, 0);
});

test("add puts a new entry in library.json, in the inbox, and creates no file", () => {
  const dir = copy();
  const before = files(dir);
  const result = addPaper(dir, ELSAYED, { now: "2026-12-18T00:00:00.000Z" });
  assert.equal(result.added, true);
  assert.equal(result.paper.key, "elsayedReorganizationBetweenPreparatory2016");
  assert.deepEqual(files(dir), before);
  const items = JSON.parse(fs.readFileSync(path.join(dir, "library.json"), "utf8"));
  assert.deepEqual(items.map((i) => i.id), ["churchlandNeuralPopulationDynamics2012", "elsayedReorganizationBetweenPreparatory2016"]);
  const added = items[1].custom.biblio;
  assert.equal(added.inbox, true);
  assert.equal(added.savedBecause, ELSAYED.savedBecause);
  // The paper already there is untouched, byte for byte.
  const original = JSON.parse(fs.readFileSync(path.join(FIXTURE, "library.json"), "utf8"));
  assert.deepEqual(items[0], original[0]);
});

test("output is deterministic: the same add on two copies gives the same bytes", () => {
  const [a, b] = [copy(), copy()];
  for (const dir of [a, b]) addPaper(dir, ELSAYED, { now: "2026-12-18T00:00:00.000Z" });
  const strip = (t) => t.replace(/"id": "[0-9a-f-]{36}"/, "UUID");
  assert.equal(strip(fs.readFileSync(path.join(a, "library.json"), "utf8")), strip(fs.readFileSync(path.join(b, "library.json"), "utf8")));
});

test("adding a paper already in the library (same DOI) writes nothing", () => {
  const dir = copy();
  const text = fs.readFileSync(path.join(dir, "library.json"), "utf8");
  const result = addPaper(dir, { title: "Anything", doi: "https://doi.org/10.1038/NATURE11129", savedBecause: "x" });
  assert.equal(result.added, false);
  assert.equal(fs.readFileSync(path.join(dir, "library.json"), "utf8"), text);
});

test("add refuses without a reason, or when Biblio's format would change an existing paper", () => {
  const dir = copy();
  assert.throws(() => addPaper(dir, { ...ELSAYED, savedBecause: "" }), RefusedError);
  const file = path.join(dir, "library.json");
  const items = JSON.parse(fs.readFileSync(file, "utf8"));
  items[0].custom.biblio.someFutureField = 1; // a field this version of Biblio does not know
  fs.writeFileSync(file, JSON.stringify(items, null, 2) + "\n");
  assert.throws(() => addPaper(dir, ELSAYED), /would change papers already/);
});

test("note appends one dated line to the existing 'From Searchbase' note", () => {
  const dir = copy();
  addPaper(dir, ELSAYED);
  const before = files(dir);
  appendNote(dir, "Added for the explainer: @[elsayedReorganizationBetweenPreparatory2016]", { date: "2026-12-18" });
  const text = fs.readFileSync(path.join(dir, "notes", "From Searchbase.md"), "utf8");
  assert.ok(text.endsWith("- 2026-12-18: Added for the explainer: @[elsayedReorganizationBetweenPreparatory2016]\n"));
  assert.ok(text.startsWith("---\nid: 0f0e0d0c"));
  assert.deepEqual(files(dir), before);
});

test("note refuses a citation key that is not in the library", () => {
  assert.throws(() => appendNote(copy(), "see @[nobody2020]"), /Not in the library/);
});

test("the tool refuses to create files", () => {
  const dir = copy();
  fs.rmSync(path.join(dir, "notes", "From Searchbase.md"));
  const before = files(dir);
  assert.throws(() => appendNote(dir, "hello"), /never creates files/);
  assert.throws(() => writeInPlace(path.join(dir, "new.json"), "", "[]"), /never creates files/);
  fs.rmSync(path.join(dir, "library.json"));
  assert.throws(() => addPaper(dir, ELSAYED), /No library.json/);
  assert.deepEqual(files(dir), before.filter((f) => f !== "library.json"));
});

test("a write refuses if the file changed since it was read", () => {
  const dir = copy();
  const file = path.join(dir, "library.json");
  const read = fs.readFileSync(file, "utf8");
  fs.appendFileSync(file, " ");
  assert.throws(() => writeInPlace(file, read, "[]\n"), /changed since it was read/);
});

test("a write refuses while a recent conflict copy is present, and ignores old ones", () => {
  const dir = copy();
  const now = Date.parse("2026-12-18T12:00:00Z");
  fs.writeFileSync(path.join(dir, "library.conflict-2026-10-19T18-19-22-740Z.json"), "[]");
  const ok = addPaper(dir, ELSAYED); // only an old conflict copy: allowed
  assert.equal(ok.added, true);
  const file = path.join(dir, "library.json");
  fs.writeFileSync(path.join(dir, "library.conflict-2026-12-18T11-00-00-000Z.json"), "[]");
  const text = fs.readFileSync(file, "utf8");
  assert.throws(() => writeInPlace(file, text, text + " ", { now }), /recent conflict copy/);
});

test("the write is in place: the file keeps its inode (what Drive's item id follows)", () => {
  const dir = copy();
  const file = path.join(dir, "library.json");
  const inode = fs.statSync(file).ino;
  addPaper(dir, ELSAYED);
  assert.equal(fs.statSync(file).ino, inode);
});

test("the command line lists, finds, adds and notes", () => {
  const dir = copy();
  const lines = [];
  const out = (l) => lines.push(l);
  run(["--library", dir, "add", "--title", ELSAYED.title, "--authors", "Elsayed, Gamaleldin F.; Lara, Antonio H.", "--year", "2016", "--doi", ELSAYED.doi, "--saved-because", "test"], out);
  run(["--library", dir, "find", "elsayed"], out);
  run(["--library", dir, "note", "Reading", "@[elsayedReorganizationBetweenPreparatory2016]"], out);
  run(["--library", dir, "list", "--json"], out);
  assert.match(lines[0], /^Added: @\[elsayedReorganizationBetweenPreparatory2016\]/);
  assert.match(lines[1], /Elsayed 2016/);
  assert.match(lines[2], /^Added to From Searchbase.md/);
  assert.equal(JSON.parse(lines[3]).length, 2);
});
