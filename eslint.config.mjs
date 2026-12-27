// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import storybook from "eslint-plugin-storybook";

import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    // The alternate dist dirs (`NEXT_DIST_DIR=.next-e2e`, `.next-throwaway`): the same family
    // .gitignore excludes, or a Playwright run leaves ~170 generated-file findings behind.
    ".next-*/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vendored skill scripts (gitignored, written by the impeccable plugin, not by this repo):
    // linting them reported ~100 warnings nobody here can act on.
    ".agents/**",
  ]),
  ...storybook.configs["flat/recommended"],
  // A typed figure is a `NumberField`: a `type="number"` field reads the comma by the browser's language
  // (doc/specs/virgola-importi.md § 7). Years, ages, months and counts are the exception: they say so on the line
  // above, with `eslint-disable-next-line no-restricted-syntax -- <which>`.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name=/^(Input|input)$/] > JSXAttribute[name.name='type'][value.value='number']",
          message: 'A figure with decimals is a NumberField, never type="number" (doc/guide/convenzioni.md). For a year, an age, months or a count, disable this line and say which.',
        },
      ],
    },
  },
]);

export default eslintConfig;
