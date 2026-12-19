# Paper mode has moved into Searchbase

Paper mode (the skim, explainer, Feynman check-in, PDF and relations graph for a library paper) was a separate local
app here (commit a33cc02). Since Searchbase task papers/pa.86 (19 December 2026) it is part of Searchbase itself,
opened from its Papers page, with no server or port of its own:

- pages: `searchbase/app/paper-mode/` (served at `/paper-mode/paper.html?key=<citation key>` and `/paper-mode/graph.html`)
- endpoints: `searchbase/scripts/lib/paper-mode/` (answered by Searchbase's agent service under `/api/paper-mode/`)
- tests: `searchbase/test/paper-mode.test.mjs`; screenshots and a scripted session: `node scripts/paper-mode-shots.mjs`

The old code is in this repository's history at a33cc02.
