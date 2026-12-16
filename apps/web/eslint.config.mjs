import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const eslintConfig = [
  {
    ignores: ["node_modules/**", "dist/**", "out/**", "public/**", "test-results/**", "playwright-report/**"],
  },
  {
    files: ["**/*.{ts,tsx,mjs,js}"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  reactHooks.configs.flat.recommended,
  prettier,
  {
    // Opinionated rules introduced by react-hooks v6. Surfaced as warnings
    // until the existing code is migrated case by case.
    rules: {
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/purity": "warn",
    },
  },
  {
    // react-three-fiber scenes mutate three.js objects inside useFrame by
    // design; the react-hooks v6 immutability rules misread that as
    // render-phase mutation.
    files: ["src/components/packs/**"],
    rules: {
      "react-hooks/immutability": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
];

export default eslintConfig;
