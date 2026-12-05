#!/usr/bin/env node
/**
 * `dotrino-update integrity <archivo.tgz>…` — imprime el `npm-integrity.json` de esos
 * tarballs. Es lo que corre el `release.yml` de cada repo, por npx:
 *
 *   npx --yes @dotrino/update@latest integrity *.tgz > npm-integrity.json
 *
 * `dotrino-update sources` — el directorio de fuentes (dónde está cada pieza):
 *
 *   dotrino-update sources                 el que manda en esta máquina, y de dónde salió
 *   dotrino-update sources keygen          un par nuevo para firmarlo (la privada, al cajón)
 *   dotrino-update sources sign <dir.json> lo firma; la llave en DOTRINO_SOURCES_KEY (DER base64 o PEM)
 *                                          y DOTRINO_SOURCES_KID. Por ejemplo:
 *     dotrino-env run --ns sources -- dotrino-update sources sign dir.json > sources.json
 *
 * `dotrino-update mirror` — rellena el espejo propio (lo corre el release.yml, src/mirror.js):
 *
 *   dotrino-update mirror [--repo owner/name --tag vX.Y.Z] [--lock package-lock.json]
 *                         [--release <archivo>]… [--index [--tag-prefix P]] [--base <url>]
 *                         [--upload s3://bucket] <x.tgz>…
 *   Sin --upload solo lista lo que subiría. --index escribe además el índice de la última
 *   release (`releases/<repo>/latest/release.json`), para actualizarse sin la API de GitHub.
 *
 * `dotrino-update verify-npm <pkg> <versión> --repo owner/name` — baja esa versión, la comprueba
 * contra la medida de su release (y, si sale del mismo sitio, contra su firma: la de la forja) y
 * deja el `.tgz` comprobado en la carpeta actual; imprime su nombre. Es lo que usa el puente a
 * npm (el release.yml de GitHub que solo reenvía): publica ESE archivo y no otro.
 *   Sale con 0 si cuadra, 3 si todavía no está (aún se está publicando) y 1 si no cuadra.
 *   Con `--tag <tag>` la release se busca en ese tag (por defecto `v<versión>`).
 *
 * `dotrino-update release-config <tag>` — qué paquete publica ese tag en el repo de la carpeta
 * actual (src/release.js), en JSON. Lo usan la forja y el puente a npm. Sale con 3 si el tag no
 * es de ninguna línea de release (no hay nada que publicar) y con 1 si la configuración no cuadra.
 */
import fs from 'node:fs'
import { buildIntegrity } from '../src/integrity.js'
import { loadSources, signSources, generateSourcesKey, validateSources } from '../src/sources.js'
import { buildMirror, uploadMirror } from '../src/mirror.js'
import { verifyNpmPackage } from '../src/npm.js'
import { releaseConfig } from '../src/release.js'
import path from 'node:path'

const USAGE = `usage: dotrino-update integrity <file.tgz>... > npm-integrity.json
       dotrino-update sources [keygen | sign <directory.json>]
       dotrino-update mirror [--repo R --tag T] [--lock F] [--release F]... [--index [--tag-prefix P]] [--base URL] [--upload s3://B] <x.tgz>...
       dotrino-update verify-npm <pkg> <version> --repo owner/name [--tag T]
       dotrino-update release-config <tag>`

const [cmd, ...args] = process.argv.slice(2)
/** @param {string} msg */
const die = (msg, code = 1) => { console.error(msg); process.exit(code) }

try {
  if (cmd === 'integrity') {
    if (!args.length || args.some((a) => a.startsWith('-'))) die(USAGE, 2)
    process.stdout.write(JSON.stringify(buildIntegrity(args), null, 2) + '\n')
  } else if (cmd === 'sources' && !args.length) {
    const { sources, from, file } = loadSources()
    process.stdout.write(JSON.stringify({ from, file, ...sources }, null, 2) + '\n')
  } else if (cmd === 'sources' && args[0] === 'keygen' && args.length === 1) {
    process.stdout.write(JSON.stringify(generateSourcesKey(), null, 2) + '\n')
  } else if (cmd === 'sources' && args[0] === 'sign' && args.length === 2) {
    const privateKey = process.env.DOTRINO_SOURCES_KEY
    const kid = process.env.DOTRINO_SOURCES_KID
    if (!privateKey || !kid) die('dotrino-update sources sign: DOTRINO_SOURCES_KEY and DOTRINO_SOURCES_KID are required')
    const directory = validateSources(JSON.parse(fs.readFileSync(args[1], 'utf8')))
    process.stdout.write(JSON.stringify(signSources(directory, { privateKey: /** @type {string} */ (privateKey), kid: /** @type {string} */ (kid) })) + '\n')
  } else if (cmd === 'mirror') {
    /** @type {{ repo?: string, tag?: string, lock?: string, base?: string, upload?: string, release: string[], tgz: string[], index: boolean, tagPrefix?: string }} */
    const o = { release: [], tgz: [], index: false }
    for (let i = 0; i < args.length; i++) {
      const a = args[i]
      const val = () => { const v = args[++i]; if (!v || v.startsWith('--')) die(`dotrino-update mirror: ${a} needs a value`, 2); return v }
      if (a === '--repo') o.repo = val()
      else if (a === '--tag') o.tag = val()
      else if (a === '--lock') o.lock = val()
      else if (a === '--base') o.base = val()
      else if (a === '--upload') o.upload = val()
      else if (a === '--release') o.release.push(val())
      else if (a === '--index') o.index = true
      else if (a === '--tag-prefix') o.tagPrefix = val()
      else if (a.startsWith('--')) die(USAGE, 2)
      else o.tgz.push(a)
    }
    if (!o.tgz.length && !o.lock && !o.release.length) die(USAGE, 2)
    const log = (/** @type {string} */ m) => console.error(m)
    const files = await buildMirror({ tarballs: o.tgz, releaseFiles: o.release, repo: o.repo, tag: o.tag, lock: o.lock || null, index: o.index, ...(o.tagPrefix ? { tagPrefix: o.tagPrefix } : {}), ...(o.base ? { base: o.base } : {}), log })
    if (o.upload) console.error(`mirror: ${uploadMirror(files, { bucket: o.upload, log })} file(s) uploaded to ${o.upload}`)
    else for (const f of files) process.stdout.write(`${f.key}\t${f.body.length}\n`)
  } else if (cmd === 'verify-npm') {
    /** @type {Record<string, string>} */
    const o = {}
    const rest = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--repo' || args[i] === '--tag') { o[args[i].slice(2)] = args[++i] || '' } else rest.push(args[i])
    }
    if (!o.repo || rest.length !== 2) die(USAGE, 2)
    const [pkg, version] = rest
    const r = await verifyNpmPackage({ pkg, version, repo: o.repo, ...(o.tag ? { tag: () => o.tag } : {}) })
    if (!r.ok) {
      // Lo que todavía no está (la release se está publicando) no es lo que no cuadra.
      const notYet = ['NO_INTEGRITY_FILE', 'INTEGRITY_UNREACHABLE', 'REGISTRY_UNREACHABLE', 'DOWNLOAD_FAILED'].includes(r.code)
      die(`dotrino-update verify-npm: ${r.code}: ${r.reason}`, notYet ? 3 : 1)
    } else {
      const out = path.basename(r.file)
      fs.copyFileSync(r.file, out)
      fs.rmSync(r.dir, { recursive: true, force: true })
      console.error(`verify-npm: ${pkg}@${version} checks out (${r.integrity.slice(0, 20)}…, from ${r.registry})`)
      process.stdout.write(out + '\n')
    }
  } else if (cmd === 'release-config' && args.length === 1) {
    try { process.stdout.write(JSON.stringify(releaseConfig({ tag: args[0] })) + '\n') } catch (e) {
      // 3 = ese tag no es de ninguna línea de release: no es un fallo, no hay nada que publicar.
      const err = /** @type {import('../src/types.js').Thrown} */ (e)
      die(`dotrino-update release-config: ${err.message}`, err.code === 'release-no-line' ? 3 : 1)
    }
  } else {
    die(USAGE, 2)
  }
} catch (e) {
  die(`dotrino-update ${cmd}: ${/** @type {Error} */ (e).message}`)
}
