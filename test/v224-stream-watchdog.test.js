import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

test('both regions wire textStreamMode and firstByteTimeoutMs across index, cli-process, cli-image-process, and client UI', async () => {
  const regionSrc = await readFile('lib/shared/region-index.js', 'utf8')
  const routesSrc = await readFile('lib/shared/region-routes.js', 'utf8')
  const proc = await readFile('lib/shared/cli-process.js', 'utf8')
  const imgShared = await readFile('lib/shared/cli-image-process.js', 'utf8')
  assert.match(regionSrc, /firstByteTimeoutMs:/u)
  assert.match(regionSrc, /textStreamMode:/u)
  assert.match(routesSrc, /'PREFLIGHT_FIRST_BYTE_TIMEOUT'/u)
  assert.match(regionSrc, /firstByteTimeoutMs:\s*current\.firstByteTimeoutMs/u)
  assert.match(proc, /firstByteTimeoutMs\s*=\s*0/u)
  assert.match(proc, /firstByteTimer/u)
  assert.match(imgShared, /firstByteTimer = setTimeout/u)
  for (const reg of ['cn', 'intl']) {
    const idx = await readFile(`lib/${reg}/index.js`, 'utf8')
    const imgProc = await readFile(`lib/${reg}/cli-image-process.js`, 'utf8')
    assert.match(idx, /createRegionPlugin\(/u)
    assert.match(imgProc, /firstByteTimeoutMs\s*=\s*0/u)
    assert.match(imgProc, /frame\.type !== 'system'\) ctrl\.clearFirstByte\(\)/u)
  }
  const client = await readFile('lib/client.js', 'utf8')
  assert.match(client, /savePref\('textStreamMode'/u)
  assert.match(client, /draft\.firstByteTimeoutMs/u)
  assert.match(client, /fix_PREFLIGHT_FIRST_BYTE_TIMEOUT/u)
})
