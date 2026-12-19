# Paper mode

A local app for understanding the papers in a Biblio library: for each paper, a **skim** (the question and the
answer), the **explainer** from Searchbase played step by step, a **Feynman check-in** (explain it back; a colleague
tells you what holds and asks about what's vague), the **PDF** with notes pinned to pages, and a **relations graph**.
Built from the approved v3 mockup (Searchbase `app/mockups/paper-mode/v3`, task papers/pa.85). Owner-only for now:
it is not part of the shared Biblio web app or the template.

    npm run paper-mode          # from the Biblio repository → http://localhost:5296

- **Reads, never writes:** the library folder (`BIBLIO_LIBRARY`, or `biblio_root` in `../searchbase/sources.json`)
  and Searchbase's `explainers/` (`SEARCHBASE_ROOT`, default `../searchbase`).
- **Saves** check-ins, levels, pinned notes and relation edits to `apps/paper-mode/.state/` (`PAPER_MODE_STATE`).
- **Starts from** `seed/papers.json` (the agent's proposed categories, tags, depth and starting levels) and
  `seed/relations.json` (the mockup's relations, none checked against the papers).
- **Claude:** the check-in and "Write the skim" run the `claude` CLI once per turn, with no tools
  (`PAPER_MODE_MODEL`, default `sonnet`).
- **Needs** poppler (`pdftoppm`, `pdfinfo`, `pdftotext`) for PDF pages.

Tests: `npm run test:paper-mode`. Screenshots and a scripted session (a pinned note and one real check-in, in a
throwaway state folder): `node apps/paper-mode/test/shots.mjs`.
