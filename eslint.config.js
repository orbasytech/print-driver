import globals from "globals";
import tseslint from "typescript-eslint";
import { nodeConfigs, nodeRules } from "@orbasy/config-eslint/node";

export default tseslint.config(
  { ignores: ["dist", "node_modules", "bin"] },
  {
    extends: nodeConfigs,
    files: ["**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: {
        ...globals.node,
      },
      parserOptions: {
        projectService: {
          allowDefaultProject: ["scripts/*.ts"],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: nodeRules,
  },
);
