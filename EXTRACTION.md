# Runbook — Extrair o Print Driver para um repositório próprio

Objetivo: mover `apps/print-driver` para um repo standalone (`orbasy-print-driver`)
que serve **N apps** em domínios diferentes, cada um com seu próprio client.

O driver já é autossuficiente em runtime (`fastify`, `@fastify/cors`,
`fastify-type-provider-zod`, `zod`; nenhum import de `@orbasy/shared`). O único
acoplamento é **build-time** (dois configs de workspace). Enquanto o driver vive
no monorepo, ele continua usando os configs compartilhados; os passos abaixo só
se aplicam **no momento do move físico**.

## 1. Mover a pasta

Copiar `apps/print-driver/` inteiro para o novo repo, incluindo:
`src/`, `helper/` (helper Go do Windows), `platform/` (NSI + systemd),
`scripts/build-binary.ts`, config `pkg` no `package.json`, `CONTRACT.md`.

## 2. Inlinar os configs de build (remover `@orbasy/*`)

Remover de `package.json` → `devDependencies`: `@orbasy/config-eslint`,
`@orbasy/config-typescript`. Garantir que `@eslint/js`, `typescript-eslint`,
`globals` continuam presentes (já estão).

### `tsconfig.json` (sem mudança — não usa extends de workspace)
Mantém `references` para `tsconfig.app.json` e `tsconfig.scripts.json`.

### `tsconfig.app.json` — trocar o `extends` por opções inline
```jsonc
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "skipLibCheck": true,
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "noImplicitAny": true,
    "noImplicitReturns": true,
    "strictNullChecks": true,
    "strictPropertyInitialization": true,
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "outDir": "./dist",
    "rootDir": "./src",
    "types": ["node"],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "bin"]
}
```
`tsconfig.scripts.json`: mesma ideia (inlinar as mesmas `compilerOptions` base;
sem `extends` de workspace).

### `eslint.config.js` — inlinar `nodeConfigs`/`nodeRules`
```js
import globals from "globals";
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const nodeConfigs = [
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
];

const nodeRules = {
  "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
  "@typescript-eslint/no-explicit-any": "warn",
  "@typescript-eslint/explicit-function-return-type": "off",
  "@typescript-eslint/explicit-module-boundary-types": "off",
  "no-console": ["warn", { allow: ["warn", "error", "log"] }],
  "no-debugger": "error",
  "prefer-const": "error",
  "no-var": "error",
  eqeqeq: ["error", "always", { null: "ignore" }],
  "@typescript-eslint/no-floating-promises": "error",
  "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
  "@typescript-eslint/await-thenable": "error",
  "@typescript-eslint/require-await": "error",
  "@typescript-eslint/consistent-type-imports": ["error", { prefer: "type-imports", fixStyle: "inline-type-imports" }],
  "@typescript-eslint/consistent-type-exports": "error",
  "@typescript-eslint/no-import-type-side-effects": "error",
  "no-throw-literal": "off",
  "@typescript-eslint/only-throw-error": "error",
  "no-process-exit": "off",
};

export default tseslint.config(
  { ignores: ["dist", "node_modules", "bin"] },
  {
    extends: nodeConfigs,
    files: ["**/*.ts"],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.node },
      parserOptions: {
        projectService: { allowDefaultProject: ["scripts/*.ts"] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: nodeRules,
  },
);
```

Após inlinar: `npm install`, depois `npm run check-types`, `npm run lint`,
`npm test` devem passar iguais aos de hoje.

## 3. CI / Release (no novo repo)

- **Fonte única de build+release+assinatura.** Pipeline: `npm run build` → `npm run package` (`@yao-pkg/pkg` gera `linux-x64` e `win-x64`; o helper Go é compilado no passo do Windows via `scripts/build-binary.ts`).
- **GitHub Releases** com tag = versão do `package.json`, publicando os binários + **checksums** (SHA-256) e, no Windows, o instalador NSIS.
- **Assinatura de código** (ponto de supply-chain): manter Authenticode (Windows) e, se houver build macOS no futuro, notarização. **Migrar os secrets de assinatura junto** — não perdê-los na troca de repo.
- Manter um alias/redireciono `latest` apontando para o release mais recente.

## 4. Downloads servidos pelos apps

Cada app mantém a rota `/downloads/print-driver/latest/...` (ver
`apps/client/src/services/driver-downloads.ts`) como **proxy/redirect** para os
assets `latest` do GitHub Release do driver. Preserva URL/branding e deixa o app
controlar qual versão recomenda.

## 5. Skew driver × apps

- O usuário tem **UM** driver servindo N apps. O driver é **backward-compatible dentro de um major** (ver `CONTRACT.md`).
- Apps **nunca** fixam versão exata nem embutem binário; só declaram `minContractVersion` e avisam em mismatch.
- **Um único dono do update:** ou o driver se auto-atualiza e os apps só checam compat, ou exatamente um app é dono do prompt de update. Nunca os dois.

## 6. Onboarding do segundo app

1. Implementar o client a partir de `CONTRACT.md` (lib HTTP e storage próprios).
2. Parear com um `label` distinto (ex.: `"app-b"`) — cada app tem sua própria impressora padrão.
3. Adicionar o domínio do app em `allowedOrigins` no `config.json` do driver — **out-of-band** (instalador/arquivo/usuário), **nunca** via endpoint.
4. Declarar `minContractVersion = 2`.
