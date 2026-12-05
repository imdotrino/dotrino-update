/**
 * @param {{ dir?: string, tag: string }} options  `dir`: la raíz del repo
 * @returns {import('./types.js').ReleaseLine}
 *   Lanza con `code`: `release-bad-config`, `release-no-line` (ningún prefijo casa con el tag),
 *   `release-no-package`, `release-private`, `release-version-mismatch`.
 */
export function releaseConfig({ dir, tag }: {
    dir?: string;
    tag: string;
}): import("./types.js").ReleaseLine;
