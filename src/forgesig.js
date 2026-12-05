/**
 * @dotrino/update/forgesig — LA FIRMA DE LA FORJA: lo que publica `dotrino-forge` sin GitHub.
 *
 * Hasta 2026-12-05 cada archivo publicado (binario, `.tgz`) llevaba una atestación de sigstore
 * firmada por un workflow de GitHub Actions, y eso es lo que comprobaba `verifyArtifact`. El dueño
 * decidió salir de GitHub (*«mejor no depender de github para nada»*): la forja compila en AWS
 * CodeBuild y firma con una llave P-256 que vive en AWS KMS y nunca sale de ahí. Solo el rol del
 * CI puede usarla.
 *
 * QUÉ LLAVES VALEN LO DICE EL DIRECTORIO DE FUENTES (`releaseKeys`, ver `./sources.js`), que
 * firma el dueño con su llave. Cambiar la llave de la forja = publicar un directorio nuevo con la
 * nueva. El directorio que trae el código lleva la primera, para que funcione sin red.
 *
 * El archivo es `<archivo>.sig.json`, al lado del archivo, con el mismo sobre que el directorio:
 *
 *   { "kid": "kms-7203a45e2a71", "payload": "<texto JSON>", "sig": "<ECDSA P-256 SHA-256, DER, base64>" }
 *   payload = { "v": 1, "repo": "imdotrino/x", "tag": "v1.2.3", "file": "x-1.2.3.tgz",
 *               "sha256": "<hex>", "signed": "<fecha ISO>" }
 *
 * Se firma el texto exacto de `payload` (nadie tiene que ponerse de acuerdo en cómo se ordena un
 * JSON). Se comprueba: la llave es una de `releaseKeys`, la firma cuadra, el `repo` es el que se
 * espera y el `sha256` es el de ESTE archivo. El nombre y el tag no deciden nada (el mismo
 * archivo puede estar en dos releases), pero se devuelven para el registro.
 */
import crypto from 'node:crypto'

export const FORGE_SIG_SUFFIX = '.sig.json'

/**
 * @param {string} message
 * @param {string} code
 */
const fail = (code, message) => ({ ok: /** @type {const} */ (false), code, reason: message })

/**
 * ¿Es esto un sobre de la forja? (y no un bundle de sigstore)
 * @param {unknown} json
 * @returns {json is import('./types.js').SignedSources}
 */
export function isForgeSignature (json) {
  const e = /** @type {Record<string, unknown> | null} */ (json && typeof json === 'object' ? json : null)
  return Boolean(e && typeof e.kid === 'string' && typeof e.payload === 'string' && typeof e.sig === 'string')
}

/**
 * El `kid` de una llave pública (SPKI DER en base64): `kms-` + 12 hex del sha256 del DER.
 * @param {string} spki
 */
export const releaseKid = (spki) => 'kms-' + crypto.createHash('sha256').update(Buffer.from(spki, 'base64')).digest('hex').slice(0, 12)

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
export function verifyForgeSignature (envelope, { sha256, repo, keys }) {
  if (!isForgeSignature(envelope)) return fail('BAD_SIGNATURE', 'not a forge signature (kid, payload, sig)')
  if (!keys || !Object.hasOwn(keys, envelope.kid)) return fail('BAD_SIGNATURE', `signed by a key the sources directory does not list (${envelope.kid})`)
  let ok = false
  try {
    const pub = crypto.createPublicKey({ key: Buffer.from(keys[envelope.kid], 'base64'), format: 'der', type: 'spki' })
    ok = crypto.verify('sha256', Buffer.from(envelope.payload, 'utf8'), pub, Buffer.from(envelope.sig, 'base64'))
  } catch (e) { return fail('BAD_SIGNATURE', `the signature of ${envelope.kid} cannot be checked: ${/** @type {Error} */ (e).message}`) }
  if (!ok) return fail('BAD_SIGNATURE', `the signature of ${envelope.kid} does not check out`)
  /** @type {any} */
  let p
  try { p = JSON.parse(envelope.payload) } catch (e) { return fail('BAD_SIGNATURE', 'the signed payload is not JSON') }
  if (p?.v !== 1) return fail('BAD_SIGNATURE', `unknown forge signature version ${p?.v}`)
  if (p.repo !== repo) return fail('BAD_SIGNATURE', `signed for ${p.repo}, not for ${repo}`)
  if (p.sha256 !== sha256) return fail('BAD_SIGNATURE', 'the signature is for another file')
  return { ok: true, out: `verified: built by dotrino-forge (${envelope.kid}) from ${p.repo} ${p.tag}`, payload: p }
}
