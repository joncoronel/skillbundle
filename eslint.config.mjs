import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";
import jsxA11y from "eslint-plugin-jsx-a11y";
import importPlugin from "eslint-plugin-import";
import globals from "globals";

// The rule set Next's `eslint-config-next` (core-web-vitals + typescript)
// gave this repo until the Next app was removed (Dec 2026), minus Next's own
// plugin: React's recommended rules, React Hooks' (with the React Compiler
// rules), the same jsx-a11y and import picks, and typescript-eslint's
// recommended rules. Same plugin versions, so the same findings.
// eslint-plugin-react-hooks is pinned to 7.0.1 for that reason: 7.1 reports new
// errors in use-media-query.ts and in vendored cubby-ui files.
const eslintConfig = defineConfig([
  {
    name: "skillbundle/react",
    files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    plugins: {
      react,
      "react-hooks": reactHooks,
      import: importPlugin,
      "jsx-a11y": jsxA11y,
    },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { sourceType: "module" },
      globals: { ...globals.browser, ...globals.node },
    },
    settings: { react: { version: "detect" } },
    rules: {
      ...react.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      "import/no-anonymous-default-export": "warn",
      "react/no-unknown-property": "off",
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "react/jsx-no-target-blank": "off",
      "jsx-a11y/alt-text": ["warn", { elements: ["img"] }],
      "jsx-a11y/aria-props": "warn",
      "jsx-a11y/aria-proptypes": "warn",
      "jsx-a11y/aria-unsupported-elements": "warn",
      "jsx-a11y/role-has-required-aria-props": "warn",
      "jsx-a11y/role-supports-aria-props": "warn",
    },
  },
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": "warn",
      "@typescript-eslint/no-unused-expressions": "warn",
    },
  },
  globalIgnores([
    // Node build/utility scripts (CommonJS, run outside the app bundle).
    "scripts/**",
    // Vendored bklit chart components, installed-as-source via the @bklit shadcn
    // registry (`npx shadcn add @bklit/...`). Third-party code we don't author:
    // its ref-during-render / animation patterns don't satisfy this repo's strict
    // React Compiler lint rules, the same way a node_module wouldn't. Treated like
    // generated/vendored code rather than linted here.
    "src/components/charts/**",
    // TanStack Router's generated route tree.
    "src/routeTree.gen.ts",
    // Build output and local state.
    "dist/**",
    ".cloudflare/**",
    // Tooling state, as in .prettierignore: Claude Code worktrees under
    // .claude/worktrees are whole checkouts, build output included.
    ".claude/**",
  ]),
]);

export default eslintConfig;
