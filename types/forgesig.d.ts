/**
 * ¿Es esto un sobre de la forja? (y no un bundle de sigstore)
 * @param {unknown} json
 * @returns {json is import('./types.js').SignedSources}
 */
export function isForgeSignature(json: unknown): json is import("./types.js").SignedSources;
/**
 * Comprueba un sobre de la forja contra un archivo.
 *
 * @param {unknown} envelope  el JSON de `<archivo>.sig.json`
 * @param {{ sha256: string, repo: string, keys: Readonly<Record<string, string>> }} options
 *   `keys`: las `releaseKeys` del directorio de fuentes (kid → SPKI DER base64)
 * @returns {{ ok: true, out: string, payload: import('./types.js').ForgeSignaturePayload } |
 *           { ok: false, code: string, reason: string }}
 *   códigos: `BAD_SIGNATURE` (no es un sobre, llave desconocida, firma que no cuadra, otro repo u
 *   otro archivo)
 */
export function verifyForgeSignature(envelope: unknown, { sha256, repo, keys }: {
    sha256: string;
    repo: string;
    keys: Readonly<Record<string, string>>;
}): {
    ok: true;
    out: string;
    payload: import("./types.js").ForgeSignaturePayload;
} | {
    ok: false;
    code: string;
    reason: string;
};
export const FORGE_SIG_SUFFIX: ".sig.json";
export function releaseKid(spki: string): string;
