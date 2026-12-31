// Daily check-in (CN) and daily active bonus beacon (INTL) against the official
// WorkBuddy / CodeBuddy endpoints. Server-side only, zero disk IO, zero external
// dependencies.
//
// Region contract:
//   - CN:   POST /v2/billing/meter/checkin-activity-status (pre-check)
//           POST /v2/billing/meter/daily-checkin           (claim)
//   - INTL: GET  /activity/growth/heatmap                  (UTC+8 idempotency)
//           POST /v2/report                                (single array event, no retry)
import { randomUUID } from 'node:crypto'
import { quotaEndpoints } from './quota-client.js'
import { timedFetch, readBoundedJson as readJson, upstreamFailure as failure, buildBillingHeaders as buildSharedBillingHeaders } from './upstream-http.js'

const CHECKIN_STATUS_PATH = '/v2/billing/meter/checkin-activity-status'
const DAILY_CHECKIN_PATH_V2 = '/v2/billing/meter/daily-checkin'
const HEATMAP_PATH = '/activity/growth/heatmap'
const STREAK_PATH = '/activity/growth/streak'
const REPORT_PATH = '/v2/report'
const CST_OFFSET_MS = 8 * 3600 * 1000

const DEFAULT_REPORT_MODEL_ID = 'deepseek-v4-flash'
const DEFAULT_REPORT_MODEL_NAME = 'DeepSeek V4 Flash'

export function cstDateString(now = Date.now()) {
  const d = new Date(now + CST_OFFSET_MS)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function cstHour(now = Date.now()) {
  return new Date(now + CST_OFFSET_MS).getUTCHours()
}

function buildBillingHeaders(region, accessToken, account = {}) {
  return buildSharedBillingHeaders(quotaEndpoints(region), accessToken, account, { includeUserId: true })
}

export function parseGrowthHeatmap(data) {
  if (!data || typeof data !== 'object') return { ok: false, litDates: [] }
  const litDates = []
  if (Array.isArray(data.cells)) {
    for (const cell of data.cells) {
      if (cell && typeof cell.date === 'string' && Number(cell.score) > 0) litDates.push(cell.date)
    }
    return { ok: true, litDates }
  }
  const entries = Object.entries(data).filter(([k, v]) => /^\d{4}-\d{2}-\d{2}$/u.test(k) && v && typeof v === 'object')
  if (entries.length > 0) {
    entries.sort(([a], [b]) => a.localeCompare(b))
    for (const [date, cell] of entries) {
      if (Number(cell.score) > 0) litDates.push(date)
    }
    return { ok: true, litDates }
  }
  return { ok: false, litDates: [] }
}

export async function runCnCheckin({ accessToken, account = {}, fetchImpl = fetch, signal, now = Date.now() } = {}) {
  if (!accessToken) return failure('CHECKIN_NO_TOKEN', 'no access token')
  const endpoints = quotaEndpoints('cn')
  const headers = buildBillingHeaders('cn', accessToken, account)
  const date = cstDateString(now)

  // Step 1: authoritative pre-check (transient failure does not block claim)
  try {
    const statusRes = await timedFetch(fetchImpl, endpoints.billingBase + CHECKIN_STATUS_PATH, {
      method: 'POST', headers, body: '{}', cache: 'no-store'
    }, { signal })
    const parsed = await readJson(statusRes, undefined, { signal })
    // 预检明确返回 401/403 时直接中止，避免对必然失败的领奖接口再发起无效请求
    if (parsed.status === 401 || parsed.status === 403) {
      return failure('CHECKIN_UNAUTHORIZED', parsed.body?.msg ?? (parsed.text || `HTTP ${parsed.status}`), { status: parsed.status })
    }
    if (parsed.status >= 200 && parsed.status < 300 && parsed.body?.code === 0 && parsed.body?.data) {
      const data = parsed.body.data
      if (data.active === false) {
        return { ok: true, date, already: false, notRecorded: true, credit: 0, energy: 0, streak: Number(data.streak_days) || 0, message: '签到活动未开启' }
      }
      if (data.today_checked_in === true) {
        return { ok: true, date, already: true, notRecorded: false, credit: 0, energy: 0, streak: Number(data.streak_days) || 0, message: '今日已签到' }
      }
    }
  } catch (error) {
    if (error?.code === 'PROXY_URL_INVALID') return failure('PROXY_URL_INVALID', error?.message ?? 'invalid proxyUrl')
    if (signal?.aborted || error?.name === 'AbortError') return failure('CHECKIN_ABORTED', 'aborted')
    if (error?.name === 'TimeoutError') return failure('CHECKIN_NETWORK', error?.message ?? 'pre-check timeout')
  }

  // Step 2: claim daily check-in
  let parsed
  try {
    const response = await timedFetch(fetchImpl, endpoints.billingBase + DAILY_CHECKIN_PATH_V2, {
      method: 'POST', headers, body: '{}', cache: 'no-store'
    }, { signal })
    parsed = await readJson(response, undefined, { signal })
  } catch (error) {
    if (error?.code === 'PROXY_URL_INVALID') return failure('PROXY_URL_INVALID', error?.message ?? 'invalid proxyUrl')
    if (signal?.aborted || error?.name === 'AbortError') return failure('CHECKIN_ABORTED', 'aborted')
    return failure('CHECKIN_NETWORK', error?.message ?? 'network error')
  }
  if (parsed.status === 401 || parsed.status === 403) {
    const authMsg = typeof parsed.body?.msg === 'string' && parsed.body.msg.trim() ? parsed.body.msg.trim() : (parsed.text || `HTTP ${parsed.status}`)
    return failure('CHECKIN_UNAUTHORIZED', authMsg, { status: parsed.status })
  }
  if (!parsed.body || typeof parsed.body !== 'object') {
    return failure('CHECKIN_FAILED', parsed.text || `HTTP ${parsed.status}`, { status: parsed.status })
  }
  const rawCode = parsed.body.code
  const hasExplicitCode = rawCode !== null && rawCode !== undefined && rawCode !== ''
  const code = hasExplicitCode ? Number(rawCode) : Number.NaN
  const msg = String(parsed.body.msg ?? '').trim()
  const data = parsed.body.data && typeof parsed.body.data === 'object' ? parsed.body.data : {}

  if (parsed.status < 200 || parsed.status >= 300) {
    return failure(parsed.status === 401 || parsed.status === 403 ? 'CHECKIN_UNAUTHORIZED' : 'CHECKIN_FAILED', msg || `HTTP ${parsed.status}`, { status: parsed.status, ...(Number.isFinite(code) ? { bizCode: code } : {}) })
  }
  if (!Number.isFinite(code)) {
    return failure('CHECKIN_FAILED', msg || 'invalid response code', { status: parsed.status })
  }
  if (code === 10001 || code === 1001) {
    if (msg.includes('失败')) return failure('CHECKIN_FAILED', msg, { status: parsed.status, bizCode: code })
    return { ok: true, date, already: true, notRecorded: false, credit: 0, energy: 0, streak: 0, message: msg || '今日已签到' }
  }
  if (code === 1002 || code === 1003) {
    return { ok: true, date, already: false, notRecorded: true, credit: 0, energy: 0, streak: 0, message: msg || '当前无领取资格' }
  }
  if (code !== 0) {
    return failure('CHECKIN_FAILED', msg || `code ${code}`, { status: parsed.status, bizCode: code })
  }
  if (msg.includes('失败')) {
    return failure('CHECKIN_FAILED', msg, { status: parsed.status, bizCode: 0 })
  }
  if (/处理中|请勿重复操作|系统繁忙|稍后再试/u.test(msg)) {
    return { ok: true, date, already: false, notRecorded: true, credit: 0, energy: 0, streak: 0, message: msg }
  }
  const credit = Number(data.credit) || 0
  const energy = Number(data.energy) || 0
  const streak = Number(data.streak ?? data.streak_days) || 0
  return {
    ok: true,
    date,
    already: false,
    notRecorded: false,
    credit,
    energy,
    streak,
    message: String(data.message ?? msg ?? '').trim() || '签到成功'
  }
}

async function readIntlStreak({ accessToken, account, fetchImpl, signal }) {
  try {
    const endpoints = quotaEndpoints('intl')
    const headers = buildBillingHeaders('intl', accessToken, account)
    const res = await timedFetch(fetchImpl, endpoints.chatBase + STREAK_PATH, {
      method: 'GET', headers, cache: 'no-store'
    }, { signal })
    const parsed = await readJson(res, undefined, { signal })
    if (parsed.status >= 200 && parsed.status < 300 && parsed.body?.code === 0) {
      const days = Number(parsed.body?.data?.streak?.days) || 0
      return days > 0 ? days : 0
    }
  } catch { /* optional metadata */ }
  return 0
}

export async function runIntlDailyBonus({ accessToken, account = {}, fetchImpl = fetch, signal, now = Date.now() } = {}) {
  if (!accessToken) return failure('CHECKIN_NO_TOKEN', 'no access token')
  const uid = String(account.uid ?? '').trim()
  if (!uid) return failure('CHECKIN_UID_MISSING', 'account uid is required for daily bonus beacon')
  const endpoints = quotaEndpoints('intl')
  const headers = buildBillingHeaders('intl', accessToken, account)
  const date = cstDateString(now)

  // Step 1: check UTC+8 heatmap idempotency
  let hmParsed
  try {
    const heatmapRes = await timedFetch(fetchImpl, endpoints.chatBase + HEATMAP_PATH, {
      method: 'GET', headers, cache: 'no-store'
    }, { signal })
    hmParsed = await readJson(heatmapRes, undefined, { signal })
  } catch (error) {
    if (error?.code === 'PROXY_URL_INVALID') return failure('PROXY_URL_INVALID', error?.message ?? 'invalid proxyUrl')
    if (signal?.aborted || error?.name === 'AbortError') return failure('CHECKIN_ABORTED', 'aborted')
    return failure('CHECKIN_NETWORK', error?.message ?? 'heatmap network error')
  }
  if (hmParsed.status >= 400 || hmParsed.body?.code !== 0) {
    const code = hmParsed.status === 401 || hmParsed.status === 403 ? 'CHECKIN_UNAUTHORIZED' : 'CHECKIN_HEATMAP_FAILED'
    return failure(code, hmParsed.body?.msg ?? hmParsed.text, { status: hmParsed.status })
  }
  const heatmap = parseGrowthHeatmap(hmParsed.body?.data)
  if (!heatmap.ok) return failure('CHECKIN_HEATMAP_FAILED', 'heatmap empty or unrecognised')

  if (heatmap.litDates.includes(date)) {
    const streak = await readIntlStreak({ accessToken, account, fetchImpl, signal })
    return { ok: true, date, already: true, notRecorded: false, credit: 0, energy: 0, streak, message: '今日已点亮' }
  }

  // Step 2: send single activity beacon (strictly array body, NO knowledgeId/knowledgeName, NO retry)
  const conversationId = `wb2api-${now}-${randomUUID().slice(0, 8)}`
  const event = {
    eventCode: 'chat_request_send',
    timestamp: now,
    reportDelay: 0,
    mode: 'craft',
    conversationId,
    requestId: conversationId,
    inputLength: 12,
    requestModelId: DEFAULT_REPORT_MODEL_ID,
    requestModelName: DEFAULT_REPORT_MODEL_NAME,
    isPlan: false,
    isAutoExecuteTerminal: false,
    isAutoModify: false,
    codebaseEnable: false,
    maxToken: 0,
    maxSteps: 0,
    temperature: 0,
    maxRetries: 0,
    mentionContexts: [],
    codebaseId: '',
    mentionContextCount: 0,
    command: '',
    expertId: '',
    recommendId: '',
    skillId: '',
    skillCount: 0,
    totalCount: 0,
    fileUri: '',
    presentAt: now,
    traceId: conversationId,
    rootRequestId: conversationId,
    parentConversationId: conversationId,
    agentName: 'default',
    agentType: 'conversation',
    userId: uid
  }

  let repParsed
  try {
    const reportRes = await timedFetch(fetchImpl, endpoints.billingBase + REPORT_PATH, {
      method: 'POST', headers, body: JSON.stringify([event]), cache: 'no-store'
    }, { signal })
    repParsed = await readJson(reportRes, undefined, { signal })
  } catch (error) {
    if (error?.code === 'PROXY_URL_INVALID') return failure('PROXY_URL_INVALID', error?.message ?? 'invalid proxyUrl')
    if (signal?.aborted || error?.name === 'AbortError') return failure('CHECKIN_ABORTED', 'aborted')
    return failure('CHECKIN_NETWORK', error?.message ?? 'report network error')
  }
  if (repParsed.status < 200 || repParsed.status >= 300) {
    const code = repParsed.status === 401 || repParsed.status === 403 ? 'CHECKIN_UNAUTHORIZED' : 'CHECKIN_REPORT_FAILED'
    return failure(code, repParsed.body?.msg ?? (repParsed.text || `HTTP ${repParsed.status}`), { status: repParsed.status })
  }
  // 拒绝非 JSON 网关错误页、空对象或非零业务码，防止误判“假成功”并缓存全天跳过重试
  if (!repParsed.body || typeof repParsed.body !== 'object' || Array.isArray(repParsed.body)) {
    return failure('CHECKIN_REPORT_FAILED', repParsed.text || 'invalid report response', { status: repParsed.status })
  }
  const hasReportCode = repParsed.body.code !== undefined && repParsed.body.code !== null && repParsed.body.code !== ''
  if (hasReportCode) {
    const bizCode = Number(repParsed.body.code)
    if (!Number.isFinite(bizCode) || bizCode !== 0) {
      return failure('CHECKIN_REPORT_FAILED', String(repParsed.body.msg ?? `code ${repParsed.body.code}`), { status: repParsed.status, ...(Number.isFinite(bizCode) ? { bizCode } : {}) })
    }
  } else if (repParsed.body.ok !== true && repParsed.body.success !== true && repParsed.body.status !== 'ok') {
    return failure('CHECKIN_REPORT_FAILED', String(repParsed.body.msg ?? repParsed.body.error ?? 'missing success confirmation'), { status: repParsed.status })
  }
  const streak = await readIntlStreak({ accessToken, account, fetchImpl, signal })
  return {
    ok: true,
    date,
    already: false,
    notRecorded: false,
    credit: 0,
    energy: 0,
    streak,
    message: streak > 0 ? `活跃信标已上报（连登 ${streak} 天），积分次日凌晨发放` : '活跃信标已上报，积分次日凌晨发放'
  }
}

export async function runRegionCheckin({ region = 'cn', accessToken, account = {}, fetchImpl = fetch, signal, now = Date.now() } = {}) {
  return region === 'intl'
    ? runIntlDailyBonus({ accessToken, account, fetchImpl, signal, now })
    : runCnCheckin({ accessToken, account, fetchImpl, signal, now })
}
