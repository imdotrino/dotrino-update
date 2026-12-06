import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { releaseConfig } from '../src/release.js'

function repo (files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-'))
  for (const [f, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    fs.writeFileSync(path.join(dir, f), JSON.stringify(body))
  }
  return dir
}

test('por defecto: v<versión> publica el paquete de la raíz', () => {
  const dir = repo({ 'package.json': { name: '@dotrino/x', version: '1.2.3' } })
  assert.deepEqual(releaseConfig({ dir, tag: 'v1.2.3' }), { kind: 'npm', tag: 'v1.2.3', prefix: 'v', dir: '.', name: '@dotrino/x', version: '1.2.3', check: '', build: '', assets: '', native: {} })
  assert.throws(() => releaseConfig({ dir, tag: 'v1.2.4' }), { code: 'release-version-mismatch' })
  assert.throws(() => releaseConfig({ dir, tag: 'agent-v1.2.3' }), { code: 'release-no-line' })
})

test('varias líneas: cada prefijo, su carpeta; el check viene de la raíz', () => {
  const dir = repo({
    'package.json': { name: '@dotrino/content', version: '0.9.0', dotrino: { release: { tags: { v: '.', 'content-client-v': 'lib' }, check: 'npm ci' } } },
    'lib/package.json': { name: '@dotrino/content-client', version: '0.3.1' }
  })
  assert.equal(releaseConfig({ dir, tag: 'v0.9.0' }).name, '@dotrino/content')
  const c = releaseConfig({ dir, tag: 'content-client-v0.3.1' })
  assert.deepEqual([c.name, c.dir, c.prefix, c.check], ['@dotrino/content-client', 'lib', 'content-client-v', 'npm ci'])
})

test('sin package.json en la raíz, dotrino.json', () => {
  const dir = repo({ 'dotrino.json': { release: { tags: { v: 'lib' } } }, 'lib/package.json': { name: '@dotrino/tunnel', version: '0.5.6' } })
  assert.equal(releaseConfig({ dir, tag: 'v0.5.6' }).dir, 'lib')
})

test('privado, carpeta fuera del repo o configuración rara: se para', () => {
  assert.throws(() => releaseConfig({ dir: repo({ 'package.json': { name: 'x', version: '1.0.0', private: true } }), tag: 'v1.0.0' }), { code: 'release-private' })
  assert.throws(() => releaseConfig({ dir: repo({ 'package.json': { name: 'x', version: '1.0.0', dotrino: { release: { tags: { v: '../otro' } } } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
  assert.throws(() => releaseConfig({ dir: repo({ 'package.json': { name: 'x', version: '1.0.0', dotrino: { release: [] } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
  assert.throws(() => releaseConfig({ dir: repo({ 'package.json': { name: 'x', version: '1.0.0', dotrino: { release: { tags: { v: 'nada' } } } } }), tag: 'v1.0.0' }), { code: 'release-no-package' })
})

test('binarios: con build, la línea publica los archivos de assets y la versión es la del tag', () => {
  const dir = repo({ 'dotrino.json': { release: { build: 'cargo build --release' } } })
  assert.deepEqual(releaseConfig({ dir, tag: 'v0.4.1' }), { kind: 'assets', tag: 'v0.4.1', prefix: 'v', dir: '.', name: '', version: '0.4.1', check: '', build: 'cargo build --release', assets: 'dist', native: {} })
  assert.throws(() => releaseConfig({ dir, tag: 'v0.4' }), { code: 'release-no-line' })
  assert.equal(releaseConfig({ dir: repo({ 'dotrino.json': { release: { build: 'x', assets: 'out' } } }), tag: 'v1.0.0' }).assets, 'out')
  assert.throws(() => releaseConfig({ dir: repo({ 'dotrino.json': { release: { build: 'x', assets: '../fuera' } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
  assert.throws(() => releaseConfig({ dir: repo({ 'dotrino.json': { release: { assets: 'dist' } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
  assert.throws(() => releaseConfig({ dir: repo({ 'dotrino.json': { release: { build: '' } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
})

test('línea como objeto: lo suyo, native por plataforma, y lo de arriba por defecto', () => {
  const dir = repo({
    'package.json': { name: 'terminal', version: '1.0.0', private: true, dotrino: { release: { check: 'npm ci', tags: {
      'agent-v': 'agent',
      'desktop-v': { dir: 'desktop', build: 'cargo build', assets: 'desktop/dist', native: { macos: 'sh mac.sh', windows: 'pwsh win.ps1' } }
    } } } },
    'agent/package.json': { name: '@dotrino/terminal-agent', version: '0.9.0' }
  })
  const d = releaseConfig({ dir, tag: 'desktop-v0.3.0' })
  assert.deepEqual(d, { kind: 'assets', tag: 'desktop-v0.3.0', prefix: 'desktop-v', dir: 'desktop', name: '', version: '0.3.0', check: 'npm ci', build: 'cargo build', assets: 'desktop/dist', native: { macos: 'sh mac.sh', windows: 'pwsh win.ps1' } })
  assert.equal(releaseConfig({ dir, tag: 'agent-v0.9.0' }).kind, 'npm')
  // Solo native, sin build en Linux: también es de binarios.
  assert.equal(releaseConfig({ dir: repo({ 'dotrino.json': { release: { tags: { v: { native: { macos: 'x' } } } } } }), tag: 'v1.0.0' }).kind, 'assets')
  assert.throws(() => releaseConfig({ dir: repo({ 'dotrino.json': { release: { tags: { v: { native: { linux: 'x' } } } } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
  assert.throws(() => releaseConfig({ dir: repo({ 'dotrino.json': { release: { tags: { v: { dir: '../x' } } } } }), tag: 'v1.0.0' }), { code: 'release-bad-config' })
})
