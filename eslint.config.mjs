import { registerHooks } from "node:module";
import { defineConfig, globalIgnores } from "eslint/config";

// TypeScript 7 ships no compiler API, and typescript-eslint (inside eslint-config-next) needs one.
// Inside the lint process only, `typescript` resolves to TypeScript 6, installed as the alias
// `typescript6`. The build, `npm run typecheck` and the `tsc` command still use TypeScript 7.
// npm links `.bin/tsc` to TS 7 (bins are linked by depth, then path: `typescript` before `typescript6`);
// `.bin/tsserver` is TS 6's, as TS 7 ships none. Not @typescript/typescript6: its dependency
// @typescript/old sorts first and would take over `tsc`.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "typescript" || specifier.startsWith("typescript/")) {
      return next(specifier.replace(/^typescript/, "typescript6"), context);
    }
    return next(specifier, context);
  },
});

// Imported after the hook, so typescript-eslint sees TS 6
const { default: nextVitals } = await import("eslint-config-next/core-web-vitals");
const { default: nextTs } = await import("eslint-config-next/typescript");

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Warn, not fail, while the existing code is brought in line; fixing these changes behaviour, so each fix gets its own PR.
    rules: {
      // React Compiler rules new in eslint-plugin-react-hooks 7; the flagged code predates them and works
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/immutability": "warn",
      // Swapping the one <a> for <Link> turns a full page load into a client-side one: a behaviour change
      "@next/next/no-html-link-for-pages": "warn",
      // One app line (components/speed.tsx) is fixed in a later PR, so this tooling-only PR changes no app code
      "prefer-const": "warn",
    },
  },
  // .claude/ holds agent worktrees, each a full checkout with its own .next/
  globalIgnores(["**/.next/**", "**/out/**", "**/build/**", "next-env.d.ts", ".claude/**", "mobile/**", "public/**", "growth/**"]),
]);
