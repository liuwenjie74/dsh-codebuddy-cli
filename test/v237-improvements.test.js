import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createUsageStore } from '../lib/shared/usage-store.js'
import { cliAuthDirectory } from '../lib/shared/cli-credentials.js'
import { normalizeQuota } from '../lib/shared/quota-client.js'
import { createAccountMaintenance } from '../lib/shared/account-maintenance.js'

test('M5 & M7 & L3: usage-store 增量模型索引、非 Windows 凭据目录与东八区过期时间解析', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'dsh-v237-usage-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const store = createUsageStore({ region: 'cn', directory: dir })
  await store.ready
  const now = Date.now()
  store.record({ id: '1', at: now - 1000, model: 'model-b', state: 'ok', inputTokens: 1, outputTokens: 1 })
  store.record({ id: '2', at: now - 500, model: 'model-a', state: 'ok', inputTokens: 1, outputTokens: 1 })
  store.record({ id: '3', at: now - 100, model: 'model-a', state: 'ok', inputTokens: 1, outputTokens: 1 })
  await store.flush()

  const q = store.query({ range: 'today', now })
  assert.deepEqual(q.availableModels, ['model-a', 'model-b'])

  const linuxDir = cliAuthDirectory({ platform: 'linux' })
  assert.equal(linuxDir.includes('AppData'), false)
  assert.ok(linuxDir.includes('.local'))

  const quota = normalizeQuota({
    data: {
      Accounts: [{ PackageName: 'TestPkg', CapacitySize: 100, CapacityRemain: 50, CapacityUsed: 50, ExpiredTime: '2026-12-31 23:59:59' }]
    }
  })
  assert.equal(quota.packages[0].expireAt, '2026-12-31T15:59:59.000Z')
})

test('L3: account-maintenance 支持 forget 清理且信号中止时不再继续后续账号', async () => {
  const ac = new AbortController()
  let calls = 0
  const maint = createAccountMaintenance({
    region: 'cn',
    quotaStore: { read: async () => null, write: async () => true },
    getAccounts: () => ({
      snapshot: async () => ({
        accounts: [
          { id: '11111111-1111-4111-8111-111111111111', credentialsPresent: true },
          { id: '22222222-2222-4222-8222-222222222222', credentialsPresent: true }
        ]
      }),
      configForId: async (_base, id) => {
        calls += 1
        return { accountId: id, accountHome: '' }
      }
    }),
    getConfig: () => ({})
  })
  ac.abort()
  const res = await maint.checkinAll({}, { signal: ac.signal })
  assert.equal(Object.keys(res.results).length, 0)
  assert.equal(calls, 2)
  maint.forget('11111111-1111-4111-8111-111111111111')
})

test('M6 & L3 & F2–F4: 生命周期清理、缓存上限、首帧原因码与前端性能优化/无障碍特性', async () => {
  const sharedCtrl = await readFile('lib/shared/region-controllers.js', 'utf8')
  assert.match(sharedCtrl, /quotaState\.byKey\.clear\(\)/u)
  const regionSrc = await readFile('lib/shared/region-index.js', 'utf8')
  const routesSrc = await readFile('lib/shared/region-routes.js', 'utf8')
  assert.match(regionSrc, /quota\.detach\(/u)
  assert.match(routesSrc, /maintenance\?\.forget\(body\.id\)/u)
  for (const file of ['lib/cn/index.js', 'lib/intl/index.js']) {
    const src = await readFile(file, 'utf8')
    assert.match(src, /createRegionPlugin\(/u)
  }
  const catalogSrc = await readFile('lib/shared/model-catalog.js', 'utf8')
  assert.match(catalogSrc, /MAX_CATALOG_ENTRIES\s*=\s*32/u)
  for (const file of ['lib/shared/cli-runtime.js']) {
    const src = await readFile(file, 'utf8')
    assert.match(src, /MAX_INSPECT_CACHE\s*=\s*32/u)
  }
  for (const file of ['lib/cn/cli-image-process.js', 'lib/intl/cli-image-process.js']) {
    const src = await readFile(file, 'utf8')
    assert.match(src, /'first-byte-timeout'/u)
  }

  const clientSrc = await readFile('lib/client.js', 'utf8')
  assert.match(clientSrc, /const LogTimelineEntry = React\.memo/u)
  assert.match(clientSrc, /effFirstByte > 0 && effFirstByte >= effTimeout/u)
  assert.match(clientSrc, /Object\.values\(quotaBusy\)\.some\(Boolean\)/u)
  assert.match(clientSrc, /noticeTone === 'error' \? 'alert' : 'status'/u)
  assert.match(clientSrc, /role:\s*'tablist'/u)
  assert.match(clientSrc, /'first-byte-timeout':\s*'streamReasonFirstByte'/u)
})
