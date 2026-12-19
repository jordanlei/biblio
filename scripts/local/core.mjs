// Load Biblio's format code (packages/core/src, TypeScript) straight from source, so the local
// tool always uses the same reader and writer as the web app. Node strips the types itself;
// this hook only adds the ".ts" that the source's extensionless imports leave out.
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (!specifier.startsWith(".") || !context.parentURL?.endsWith(".ts")) throw error;
      for (const suffix of [".ts", "/index.ts"]) {
        try {
          return next(specifier + suffix, context);
        } catch {}
      }
      throw error;
    }
  }
});

// Only the modules the local tool needs (the sync engine uses syntax Node cannot strip).
const load = (path) => import(new URL(`../../packages/core/src/${path}`, import.meta.url).href);
export const core = Object.assign({}, ...(await Promise.all(["library/format.ts", "paper.ts", "dedupe.ts", "markdown.ts"].map(load))));
