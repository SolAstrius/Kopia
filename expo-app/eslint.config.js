// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

const expoRuleNames = expoConfig.flatMap((entry) => Object.keys(entry.rules ?? {}));
const disabledExpoRules = Object.fromEntries(expoRuleNames.map((rule) => [rule, "off"]));

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [".expo/**", "dist*/**"],
  },
  {
    files: ["**/*.{js,jsx,ts,tsx}"],
    // Expo 57's import/no-duplicates rule currently deadlocks on TSX in the
    // bundled desktop runtime. Reuse the preset's parser/plugins and select a
    // stable correctness set here; TypeScript supplies the type checking.
    rules: {
      ...disabledExpoRules,
      eqeqeq: "error",
      "expo/no-dynamic-env-var": "error",
      "expo/no-env-var-destructuring": "error",
      "import/first": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "error",
      "no-var": "error",
      "react-hooks/exhaustive-deps": "warn",
      "react-hooks/rules-of-hooks": "error",
      "react/jsx-key": "error",
      "react/jsx-no-duplicate-props": "error",
      "react/jsx-no-undef": "error",
      "react/no-children-prop": "error",
      "react/no-danger-with-children": "error",
    },
  },
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
]);
