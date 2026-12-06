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
 *
 * UNA LÍNEA PUEDE SER UN OBJETO, con lo suyo: `{ "dir", "check", "build", "assets", "native" }`.
 * `native` son los binarios que no salen de Linux: `{ "macos": "<orden>", "windows": "<orden>" }`,
 * que se corren en la raíz del repo en ESA máquina (bash en macOS, PowerShell en Windows) y dejan
 * sus archivos en la misma carpeta `assets`. La forja compila lo de Linux (`build`, si lo hay) y
 * espera a los demás: las máquinas del dueño los compilan (dotrino-forge/bin/native-agent.sh).
 *
 *   "tags": { "agent-v": "agent",
 *             "desktop-v": { "build": "…", "assets": "desktop/dist", "native": { "macos": "…" } } }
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

const NATIVE_PLATFORMS = ['macos', 'windows']
/** @param {unknown} d */
const inRepo = (d) => typeof d === 'string' && !!d && !path.isAbsolute(d) && !d.split(/[\\/]/).includes('..')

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
  if (!tags || typeof tags !== 'object' || Array.isArray(tags)) throw fail('release: dotrino.release.tags must map a tag prefix to a folder inside the repo', 'release-bad-config')
  // El prefijo más largo que casa: `agent-v` gana a `v` para `agent-v1.2.3`... y `v` no casa con
  // `agent-v…` de todos modos. Lo que sigue al prefijo tiene que ser una versión.
  const prefix = Object.keys(tags).filter((p) => tag.startsWith(p) && /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(tag.slice(p.length)))
    .sort((a, b) => b.length - a.length)[0]
  // Cada línea: una carpeta (string) o un objeto { dir, check, build, assets, native }. Lo que el
  // objeto no dice lo pone la configuración de arriba (`check`, `build`, `assets`).
  for (const v of Object.values(tags)) {
    const d = typeof v === 'string' ? v : v && typeof v === 'object' && !Array.isArray(v) ? (v.dir ?? '.') : undefined
    if (!inRepo(d)) throw fail('release: dotrino.release.tags must map a tag prefix to a folder inside the repo', 'release-bad-config')
  }
  if (prefix === undefined) throw fail(`release: no release line for the tag ${tag} (tags: ${Object.keys(tags).join(', ')})`, 'release-no-line')
  const entry = tags[prefix]
  const line = typeof entry === 'string' ? { dir: entry } : { dir: '.', ...entry }
  const check = line.check ?? cfg?.check
  const build = line.build ?? cfg?.build
  const native = line.native ?? {}
  if (check !== undefined && typeof check !== 'string') throw fail('release: dotrino.release.check must be a string', 'release-bad-config')
  if (build !== undefined && (typeof build !== 'string' || !build)) throw fail('release: dotrino.release.build must be a command', 'release-bad-config')
  if (!native || typeof native !== 'object' || Array.isArray(native) || !Object.entries(native).every(([k, c]) => NATIVE_PLATFORMS.includes(k) && typeof c === 'string' && c)) {
    throw fail(`release: native must map a platform (${NATIVE_PLATFORMS.join(', ')}) to a command`, 'release-bad-config')
  }
  const binaries = build !== undefined || Object.keys(native).length > 0
  const assets = line.assets ?? cfg?.assets ?? 'dist'
  if (!inRepo(assets)) throw fail('release: dotrino.release.assets must be a folder inside the repo', 'release-bad-config')
  if ((line.assets ?? cfg?.assets) !== undefined && !binaries) throw fail('release: dotrino.release.assets needs build or native', 'release-bad-config')
  if (binaries) {
    const version = tag.slice(prefix.length)
    return { kind: 'assets', tag, prefix, dir: line.dir, name: '', version, check: check || '', build: build || '', assets, native }
  }
  const pkg = readJson(path.join(dir, line.dir, 'package.json'))
  if (!pkg?.name || !pkg?.version) throw fail(`release: ${line.dir}/package.json is missing or has no name/version`, 'release-no-package')
  if (pkg.private) throw fail(`release: ${pkg.name} (${line.dir}) is private`, 'release-private')
  if (tag !== prefix + pkg.version) throw fail(`release: the tag ${tag} does not match ${pkg.name}@${pkg.version} (${prefix}${pkg.version})`, 'release-version-mismatch')
  return { kind: 'npm', tag, prefix, dir: line.dir, name: pkg.name, version: pkg.version, check: check || '', build: '', assets: '', native: {} }
}
