/**
 * @dotrino/update/release — QUÉ PAQUETE PUBLICA UN TAG. Lo leen igual la forja
 * (`dotrino-forge/ci/release.sh`, lo oficial) y el puente a npm (`release.yml` de GitHub), para
 * que los dos publiquen lo mismo sin que cada uno lo decida por su lado.
 *
 * La configuración va en el `package.json` de la raíz del repo (`dotrino.release`), o en
 * `dotrino.json` (`release`) si la raíz no tiene `package.json`:
 *
 *   "dotrino": { "release": { "tags": { "v": ".", "agent-v": "agent" }, "check": "npm ci && …" } }
 *
 *   tags   prefijo del tag → carpeta del paquete. Por defecto `{ "v": "." }`. Un tag
 *          `<prefijo><versión>` publica el paquete de esa carpeta, y su versión tiene que ser esa.
 *   check  lo que se comprueba antes de publicar (desde la raíz del repo). Sin él: npm ci,
 *          type-check, test y `@dotrino/roadmap check`, en la carpeta del paquete.
 *
 * BINARIOS (un servidor .NET, un ejecutable de Rust…): con `build`, la línea no publica un
 * paquete de npm sino los archivos que `build` deja en la carpeta `assets` (por defecto `dist`),
 * que van firmados al espejo como una release. La versión es la del tag: que coincida con la del
 * proyecto (`Cargo.toml`, `.csproj`) lo comprueba el propio `build`, que la recibe en `$VERSION`.
 *
 *   "release": { "build": "cargo test --locked && …", "assets": "dist" }
 */
import fs from 'node:fs'
import path from 'node:path'

/**
 * @param {string} message
 * @param {string} code
 */
const fail = (message, code) => Object.assign(new Error(message), { code })

/** @param {string} file */
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return undefined } }

/**
 * @param {{ dir?: string, tag: string }} options  `dir`: la raíz del repo
 * @returns {import('./types.js').ReleaseLine}
 *   Lanza con `code`: `release-bad-config`, `release-no-line` (ningún prefijo casa con el tag),
 *   `release-no-package`, `release-private`, `release-version-mismatch`.
 */
export function releaseConfig ({ dir = '.', tag }) {
  const root = readJson(path.join(dir, 'package.json'))
  const cfg = root ? root.dotrino?.release : readJson(path.join(dir, 'dotrino.json'))?.release
  if (cfg !== undefined && (!cfg || typeof cfg !== 'object' || Array.isArray(cfg))) throw fail('release: dotrino.release must be an object', 'release-bad-config')
  const tags = cfg?.tags ?? { v: '.' }
  if (!tags || typeof tags !== 'object' || Array.isArray(tags) || !Object.values(tags).every((d) => typeof d === 'string' && d && !path.isAbsolute(d) && !d.split(/[\\/]/).includes('..'))) {
    throw fail('release: dotrino.release.tags must map a tag prefix to a folder inside the repo', 'release-bad-config')
  }
  if (cfg?.check !== undefined && typeof cfg.check !== 'string') throw fail('release: dotrino.release.check must be a string', 'release-bad-config')
  if (cfg?.build !== undefined && (typeof cfg.build !== 'string' || !cfg.build)) throw fail('release: dotrino.release.build must be a command', 'release-bad-config')
  const assets = cfg?.assets ?? 'dist'
  if (typeof assets !== 'string' || !assets || path.isAbsolute(assets) || assets.split(/[\\/]/).includes('..')) throw fail('release: dotrino.release.assets must be a folder inside the repo', 'release-bad-config')
  if (cfg?.assets !== undefined && cfg?.build === undefined) throw fail('release: dotrino.release.assets needs dotrino.release.build', 'release-bad-config')
  // El prefijo más largo que casa: `agent-v` gana a `v` para `agent-v1.2.3`... y `v` no casa con
  // `agent-v…` de todos modos. Lo que sigue al prefijo tiene que ser una versión.
  const prefix = Object.keys(tags).filter((p) => tag.startsWith(p) && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag.slice(p.length)))
    .sort((a, b) => b.length - a.length)[0]
  if (prefix === undefined) throw fail(`release: no release line for the tag ${tag} (tags: ${Object.keys(tags).join(', ')})`, 'release-no-line')
  const pkgDir = tags[prefix]
  if (cfg?.build) {
    const version = tag.slice(prefix.length)
    return { kind: 'assets', tag, prefix, dir: pkgDir, name: '', version, check: cfg.check || '', build: cfg.build, assets }
  }
  const pkg = readJson(path.join(dir, pkgDir, 'package.json'))
  if (!pkg?.name || !pkg?.version) throw fail(`release: ${pkgDir}/package.json is missing or has no name/version`, 'release-no-package')
  if (pkg.private) throw fail(`release: ${pkg.name} (${pkgDir}) is private`, 'release-private')
  if (tag !== prefix + pkg.version) throw fail(`release: the tag ${tag} does not match ${pkg.name}@${pkg.version} (${prefix}${pkg.version})`, 'release-version-mismatch')
  return { kind: 'npm', tag, prefix, dir: pkgDir, name: pkg.name, version: pkg.version, check: cfg?.check || '', build: '', assets: '' }
}
