import pkg from "../package.json" with { type: "json" };

export const DRIVER_VERSION: string = pkg.version;

// Versão do contrato HTTP (major). Incrementa em mudança breaking; dentro de um
// major só entram mudanças aditivas. Cada app declara um minContractVersion.
export const CONTRACT_VERSION = 2;
