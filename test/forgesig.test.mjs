import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { verifyForgeSignature, isForgeSignature, releaseKid } from '../src/forgesig.js'
import { verifyArtifact } from '../src/fetch.js'
import { BUILTIN_SOURCES, validateSources } from '../src/sources.js'

// Una P-256 como la de KMS: firma ECDSA SHA-256 en DER, que es lo que devuelve `kms sign`.
const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const kid = releaseKid(spki)
const keys = { [kid]: spki }
const REPO = 'imdotrino/dotrino-x'

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')
function sign (fields, { k = privateKey, id = kid } = {}) {
  const payload = JSON.stringify({ v: 1, repo: REPO, tag: 'v1.0.0', file: 'x-1.0.0.tgz', signed: '2026-12-05T00:00:00Z', ...fields })
  return { kid: id, payload, sig: crypto.sign('sha256', Buffer.from(payload), k).toString('base64') }
}

test('el kid sale de la llave pública, y la del código es la de KMS', () => {
  assert.match(kid, /^kms-[0-9a-f]{12}$/)
  for (const [k, v] of Object.entries(BUILTIN_SOURCES.releaseKeys || {})) assert.equal(releaseKid(v), k)
  assert.ok(Object.keys(BUILTIN_SOURCES.releaseKeys || {}).length >= 1)
})

test('una firma buena de ESTE archivo y ESTE repo pasa', () => {
  const bytes = Buffer.from('hola')
  const v = verifyForgeSignature(sign({ sha256: sha(bytes) }), { sha256: sha(bytes), repo: REPO, keys })
  assert.equal(v.ok, true)
  assert.match(v.ok ? v.out : '', /dotrino-forge/)
})

test('otro archivo, otro repo, otra llave o un cambio en lo firmado: no pasa', () => {
  const h = sha(Buffer.from('hola'))
  const good = sign({ sha256: h })
  assert.equal(verifyForgeSignature(good, { sha256: sha(Buffer.from('otro')), repo: REPO, keys }).ok, false)
  assert.equal(verifyForgeSignature(good, { sha256: h, repo: 'imdotrino/otro', keys }).ok, false)
  assert.equal(verifyForgeSignature(good, { sha256: h, repo: REPO, keys: {} }).ok, false)
  const other = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey
  assert.equal(verifyForgeSignature(sign({ sha256: h }, { k: other }), { sha256: h, repo: REPO, keys }).ok, false)
  const tampered = { ...good, payload: good.payload.replace('v1.0.0', 'v9.9.9') }
  assert.equal(verifyForgeSignature(tampered, { sha256: h, repo: REPO, keys }).ok, false)
  assert.equal(isForgeSignature({ dsseEnvelope: {} }), false)
})

test('el directorio valida releaseKeys y sigue aceptando uno sin ellas', () => {
  validateSources(BUILTIN_SOURCES)
  const { releaseKeys, ...old } = BUILTIN_SOURCES
  validateSources(old)
  assert.throws(() => validateSources({ ...BUILTIN_SOURCES, releaseKeys: [] }), { code: 'sources-invalid' })
  assert.throws(() => validateSources({ ...BUILTIN_SOURCES, releaseKeys: { x: 3 } }), { code: 'sources-invalid' })
})

test('verifyArtifact: con un sobre de la forja verifica sin sigstore y sin GitHub', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forgesig-'))
  const file = path.join(dir, 'x-1.0.0.tgz')
  fs.writeFileSync(file, 'binario')
  const env = sign({ sha256: sha(fs.readFileSync(file)) })
  const urls = []
  const fetchImpl = async (url) => { urls.push(url); return { ok: true, status: 200, json: async () => env } }
  const v = await verifyArtifact(file, { repo: REPO, fetchImpl, sigstore: null, attestation: 'https://m.example.com/x-1.0.0.tgz.sig.json', releaseKeys: keys })
  assert.equal(v.ok, true)
  assert.deepEqual(urls, ['https://m.example.com/x-1.0.0.tgz.sig.json'])
  const bad = await verifyArtifact(file, { repo: 'imdotrino/otro', fetchImpl, sigstore: null, attestation: 'https://m.example.com/x-1.0.0.tgz.sig.json', releaseKeys: keys })
  assert.equal(bad.ok, false)
  assert.equal(bad.ok ? '' : bad.code, 'BAD_SIGNATURE')
  fs.rmSync(dir, { recursive: true, force: true })
})
