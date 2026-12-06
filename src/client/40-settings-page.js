    function CodeBuddySettingsPage(props) {
      useScopedStyles()
      const { t, statusUrl } = props
      const actionUrl = props.actionUrl ?? ACTION_PATH
      const form = props.form ?? props.legacyForm
      const snapshot = useFormSnapshot(form)
      const value = snapshot?.value ?? {}
      const [draft, setDraft] = React.useState(() => ({ ...value }))
      const [dirty, setDirty] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [rewriteBusy, setRewriteBusy] = React.useState(false)
      const [captureBusy, setCaptureBusy] = React.useState(false)
      // The catalog-sync, image-inlining and log-level switches share one
      // busy flag because they all commit through savePref below.
      const [prefBusy, setPrefBusy] = React.useState(false)
      // Every account carries its own balance and its own pending authorisation
      // link, so two rows never share a busy flag or a URL.
      const [balances, setBalances] = React.useState({})
      const [quotaUrls, setQuotaUrls] = React.useState({})
      const [quotaBusy, setQuotaBusy] = React.useState({})
      // A refresh whose numbers do not change is indistinguishable from a click
      // that did nothing, so each row keeps the outcome of its own last attempt.
      const [quotaNotes, setQuotaNotes] = React.useState({})
      const [notice, setNotice] = React.useState('')
      const [noticeTone, setNoticeTone] = React.useState('info')
      const [noticeSeq, setNoticeSeq] = React.useState(0)
      // 统一 Toast 状态机：任何提示更新均显式指定 tone 并递增序号，避免成功提示沿用红色错误边框或重复点击不重计倒计时
      const showOk = React.useCallback((msg) => { setNoticeTone('ok'); setNotice(msg); setNoticeSeq((n) => n + 1) }, [])
      const showError = React.useCallback((msg) => { setNoticeTone('error'); setNotice(msg); setNoticeSeq((n) => n + 1) }, [])
      const showInfo = React.useCallback((msg) => { setNoticeTone('info'); setNotice(msg); setNoticeSeq((n) => n + 1) }, [])
      const clearNotice = React.useCallback(() => { setNoticeTone('info'); setNotice('') }, [])
      const [status, setStatus] = React.useState()
      const lastStatusJsonRef = React.useRef('')
      // 对 /status 轮询与操作回包做摘要去重，内容未变时跳过 setStatus 避免 10s 全树无意义重绘
      const applyStatus = React.useCallback((next) => {
        let serialized = ''
        try { serialized = JSON.stringify(next) } catch { serialized = '' }
        if (serialized && serialized === lastStatusJsonRef.current) return
        lastStatusJsonRef.current = serialized
        setStatus(next)
      }, [])
      const [checking, setChecking] = React.useState(false)
      const [netProbeBusy, setNetProbeBusy] = React.useState(false)
      const [netProbe, setNetProbe] = React.useState(null)
      const [action, setAction] = React.useState('')
      const [search, setSearch] = React.useState('')
      const [logBusy, setLogBusy] = React.useState(false)
      const [logReport, setLogReport] = React.useState(null)
      const [confirmClear, setConfirmClear] = React.useState(false)
      const [addStep, setAddStep] = React.useState('')
      const [pendingAdd, setPendingAdd] = React.useState('')
      const [confirmAccountRemoval, setConfirmAccountRemoval] = React.useState('')
      const [activeSection, setActiveSection] = React.useState('connection')
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      // Column sort cycles ascending -> descending -> catalog order. An empty
      // sortKey keeps the CLI's own ordering, so the default view is unchanged.
      const [sortKey, setSortKey] = React.useState('')
      const [sortDir, setSortDir] = React.useState(1)
      // The last successful visibility batch, so one click can reverse it.
      const [lastBatch, setLastBatch] = React.useState(null)
      const [usageChartMode, setUsageChartMode] = React.useState('tokens')
      const localDateStr = (offsetDays = 0) => {
        const d = new Date(Date.now() + offsetDays * 86400000)
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
      }
      const [usageRange, setUsageRange] = React.useState('today')
      const [usageFrom, setUsageFrom] = React.useState(() => localDateStr(-6))
      const [usageTo, setUsageTo] = React.useState(() => localDateStr(0))
      const [usageModel, setUsageModel] = React.useState('')
      const [usageQuery, setUsageQuery] = React.useState(null)
      const [usageError, setUsageError] = React.useState(false)
      const [usageLoading, setUsageLoading] = React.useState(false)
      const [usageRefreshSeq, setUsageRefreshSeq] = React.useState(0)
      const logSeq = React.useRef(0)
      const usageUrl = props.usageUrl ?? ('/plugins/dsh-codebuddy-cli-' + (props.region ?? 'cn') + '/usage')
      const [logViewRaw, setLogViewRaw] = React.useState(false)
      const [logCollapsed, setLogCollapsed] = React.useState(false)
      const [feedbackOpen, setFeedbackOpen] = React.useState(false)
      const [logFilterState, setLogFilterState] = React.useState('all')
      const [logFilterQuery, setLogFilterQuery] = React.useState('')
      const [logHideCancelled, setLogHideCancelled] = React.useState(false)
      const [renamingId, setRenamingId] = React.useState('')
      const [renameDraft, setRenameDraft] = React.useState('')
      const [capImages, setCapImages] = React.useState(false)
      const [capReasoning, setCapReasoning] = React.useState(false)
      const [capLowMult, setCapLowMult] = React.useState(false)
      const [modelStateFilter, setModelStateFilter] = React.useState('all')
      const [maintBusy, setMaintBusy] = React.useState('')
      React.useEffect(() => {
        if (!dirty && snapshot?.status === 'ready') setDraft({ ...snapshot.value })
      }, [snapshot?.status, snapshot?.revision, snapshot?.value, dirty])
      const mountedRef = React.useRef(true)
      const abortControllersRef = React.useRef(null)
      if (!abortControllersRef.current) abortControllersRef.current = new Set()
      const timersRef = React.useRef(null)
      if (!timersRef.current) timersRef.current = new Set()
      // 统一托管延迟定时器，组件卸载时自动清理避免内存与回调残留
      const scheduleTimer = (fn, ms) => {
        const timers = timersRef.current
        const id = setTimeout(() => {
          timers.delete(id)
          if (mountedRef.current) fn()
        }, ms)
        timers.add(id)
        return id
      }
      React.useEffect(() => {
        mountedRef.current = true
        const controllers = abortControllersRef.current
        const timers = timersRef.current
        return () => {
          mountedRef.current = false
          for (const ctrl of controllers) {
            try { ctrl.abort() } catch { /* ignore */ }
          }
          controllers.clear()
          for (const id of timers) clearTimeout(id)
          timers.clear()
        }
      }, [])
      // 统一为前端异步请求附加超时与卸载中止保护，避免挂起或卸载后残留请求
      const fetchBounded = async (url, init = {}, timeoutMs = 25000) => {
        if (typeof AbortController !== 'function') return fetch(url, init)
        const controller = new AbortController()
        const controllers = abortControllersRef.current
        controllers.add(controller)
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
          return await fetch(url, { ...init, signal: controller.signal })
        } finally {
          clearTimeout(timer)
          controllers.delete(controller)
        }
      }
      // 可随组件卸载立即中止的延迟等待，用于安装轮询等长等待场景
      const sleepBounded = (ms) => new Promise((resolve) => {
        if (!mountedRef.current) { resolve(false); return }
        if (typeof AbortController !== 'function') {
          scheduleTimer(() => resolve(mountedRef.current), ms)
          return
        }
        const controller = new AbortController()
        const controllers = abortControllersRef.current
        controllers.add(controller)
        const done = (ok) => {
          clearTimeout(timer)
          controllers.delete(controller)
          resolve(ok)
        }
        const timer = setTimeout(() => done(mountedRef.current), ms)
        controller.signal.addEventListener('abort', () => done(false), { once: true })
      })
      const clearAccountUiCache = (id) => {
        if (!id) return
        quotaAsked.current?.delete(id)
        setBalances((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setQuotaUrls((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setQuotaNotes((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
      }
      const quotaAsked = React.useRef(null)
      const quotaSeq = React.useRef({})
      const nextQuotaSeq = (key) => {
        const next = (quotaSeq.current[key] || 0) + 1
        quotaSeq.current[key] = next
        return next
      }
      const loadBalances = async (rows) => {
        await Promise.all(rows.map(async (row) => {
          const key = row.id || 'legacy'
          const seq = nextQuotaSeq(key)
          try {
            const response = await fetchBounded(actionUrl, {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
              body: JSON.stringify({ action: 'quotaRead', accountId: row.id ?? null }), cache: 'no-store'
            }, 25000)
            const result = await response.json()
            if (!mountedRef.current || quotaSeq.current[key] !== seq) return
            const nextBal = (result && result.ok === true && result.balance)
              ? result.balance
              : { available: false, code: typeof result?.code === 'string' ? result.code : 'QUOTA_NOT_AUTHORIZED' }
            setBalances((current) => ({ ...current, [key]: nextBal }))
          } catch {
            if (!mountedRef.current || quotaSeq.current[key] !== seq) return
            quotaAsked.current?.delete(key)
            setBalances((current) => ({ ...current, [key]: { available: false, code: 'QUOTA_NETWORK' } }))
          }
        }))
      }
      const statusSeqRef = React.useRef(0)
      React.useEffect(() => {
        if (snapshot?.status !== 'ready' || props.activeRegion === false) return
        let inFlightController = null
        let disposed = false
        const refresh = () => {
          if (disposed || (typeof document !== 'undefined' && document.hidden === true)) return
          // 递增序号并中止上一轮未完成请求，杜绝旧响应晚到覆写新状态
          const seq = ++statusSeqRef.current
          if (inFlightController) { try { inFlightController.abort() } catch {} }
          const reqController = typeof AbortController === 'function' ? new AbortController() : null
          inFlightController = reqController
          const reqTimeout = reqController ? setTimeout(() => { try { reqController.abort() } catch {} }, 15000) : null
          fetch(statusUrl, { ...(reqController ? { signal: reqController.signal } : {}), cache: 'no-store' })
            .then((response) => response.ok ? response.json() : Promise.reject(new Error('status unavailable')))
            .then((result) => {
              if (!disposed && mountedRef.current && statusSeqRef.current === seq && isStatus(result)) applyStatus(result)
            })
            .catch(() => {})
            .finally(() => {
              if (reqTimeout) clearTimeout(reqTimeout)
              if (inFlightController === reqController) inFlightController = null
            })
        }
        refresh()
        let timer = setInterval(refresh, action ? 1500 : 10000)
        const onVis = () => {
          if (document.hidden) {
            if (timer) { clearInterval(timer); timer = null }
          } else {
            refresh()
            if (!timer) timer = setInterval(refresh, action ? 1500 : 10000)
          }
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVis)
        }
        return () => {
          disposed = true
          statusSeqRef.current++
          if (timer) clearInterval(timer)
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVis)
          }
          if (inFlightController) { try { inFlightController.abort() } catch {} }
        }
      }, [statusUrl, action, snapshot?.status, props.activeRegion])
      React.useEffect(() => {
        quotaAsked.current?.clear()
      }, [actionUrl, props.region])
      React.useEffect(() => {
        if (snapshot?.status !== 'ready' || props.activeRegion === false) return
        if (activeSection !== 'accounts' || !status?.accounts) return
        // Every row is asked, not just the ones whose CLI record looks readable. The
        // default CLI login is one machine-wide file that either region can own, so its
        // readability says nothing about whether credits can be read -- gating on it kept
        // the row showing "authorise credits" for ever while a stored grant sat on disk.
        // When the server has nothing usable it answers with a typed reason and no
        // network call, so asking is cheap and always ends in a terminal state.
        if (!quotaAsked.current) quotaAsked.current = new Set()
        const rows = (props.region === 'intl' ? [] : [{ id: null, pathError: false }])
          .concat((status.accounts.accounts || []).map((account) => ({ id: account.id, pathError: account.pathError === true })))
        // A broken isolation directory is a real failure rather than a credential
        // question: the server rejects it before any read, and its row states the path
        // problem while rendering no credit panel at all.
        const pending = rows.filter((row) => !row.pathError && !quotaAsked.current.has(row.id || 'legacy'))
        if (!pending.length) return
        for (const row of pending) quotaAsked.current.add(row.id || 'legacy')
        loadBalances(pending)
      }, [snapshot?.status, props.activeRegion, props.region, actionUrl, activeSection, status?.accounts])
      React.useEffect(() => {
        if (snapshot?.status !== 'ready' || props.activeRegion === false) return
        if (activeSection !== 'usage') return
        let cancelled = false
        const controller = new AbortController()
        setUsageLoading(true)
        setUsageError(false)
        const qs = new URLSearchParams()
        qs.set('range', usageRange)
        if (usageRange === 'custom') {
          if (usageFrom) qs.set('from', usageFrom)
          if (usageTo) qs.set('to', usageTo)
        }
        if (usageModel) qs.set('model', usageModel)
        fetch(`${usageUrl}?${qs.toString()}`, { signal: controller.signal, cache: 'no-store' })
          .then((r) => r.ok ? r.json() : Promise.reject(new Error('usage unavailable')))
          .then((data) => { if (!cancelled && data && typeof data === 'object') { setUsageQuery(data); setUsageError(false) } })
          .catch((err) => { if (!cancelled && err?.name !== 'AbortError') setUsageError(true) })
          .finally(() => { if (!cancelled) setUsageLoading(false) })
        return () => { cancelled = true; controller.abort() }
      }, [snapshot?.status, props.activeRegion, activeSection, usageUrl, usageRange, usageFrom, usageTo, usageModel, usageRefreshSeq, status?.usage?.calls])
      React.useEffect(() => {
        if (snapshot?.status !== 'ready' || props.activeRegion === false) return
        if (activeSection !== 'logs' || logCollapsed || logReport !== null) return
        let cancelled = false
        const seq = ++logSeq.current
        const controller = new AbortController()
        setLogBusy(true)
        fetch(props.diagnosticsUrl ?? DIAGNOSTICS_PATH, { signal: controller.signal, cache: 'no-store' })
          .then((response) => response.ok ? response.json() : Promise.reject(new Error('logs unavailable')))
          .then((result) => { if (!cancelled && mountedRef.current && logSeq.current === seq) setLogReport(result) })
          .catch(() => {})
          .finally(() => { if (!cancelled && mountedRef.current && logSeq.current === seq) setLogBusy(false) })
        return () => { cancelled = true; controller.abort() }
      }, [snapshot?.status, props.activeRegion, activeSection, logCollapsed, logReport, props.diagnosticsUrl])
      const saveRef = React.useRef(null)
      React.useEffect(() => {
        if (!notice) { setNoticeTone('info'); return }
        if (notice.includes('\n') || notice.length > 48) return
        const timer = setTimeout(() => { clearNotice() }, 4500)
        return () => clearTimeout(timer)
      }, [notice, noticeSeq, clearNotice])
      React.useEffect(() => {
        if (props.activeRegion === false || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
        const onKeyDown = (event) => {
          if ((event.ctrlKey || event.metaKey) && String(event.key || '').toLowerCase() === 's') {
            if (dirty && !busy && !action && snapshot?.writable !== false && typeof saveRef.current === 'function') {
              event.preventDefault()
              saveRef.current()
            }
          }
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
      }, [props.activeRegion, dirty, busy, action, snapshot?.writable])
      const memoModels = React.useMemo(() => {
        const models = Array.isArray(status?.catalog?.models) ? status.catalog.models : []
        const hiddenModels = new Set(Array.isArray(status?.modelPreferences?.hidden) ? status.modelPreferences.hidden : [])
        const q = search.toLowerCase()
        const filtered = models.filter((item) => {
          if (modelStateFilter === 'enabled' && hiddenModels.has(item.id)) return false
          if (modelStateFilter === 'disabled' && !hiddenModels.has(item.id)) return false
          if (!`${item.name} ${item.id}`.toLowerCase().includes(q)) return false
          if (capImages && item.supportsImages !== true) return false
          if (capReasoning && item.supportsReasoning !== true) return false
          if (capLowMult && !(typeof item.multiplier === 'number' && item.multiplier <= 1)) return false
          return true
        })
        const sortVal = (item, key) => {
          if (key === 'modelName') return item.name ?? ''
          if (key === 'modelState') return hiddenModels.has(item.id) ? 1 : 0
          if (key === 'multiplier') return typeof item.multiplier === 'number' ? item.multiplier : Number.POSITIVE_INFINITY
          if (key === 'context') return item.contextWindow ?? 0
          return 0
        }
        const shown = filtered.slice().sort((a, b) => {
          const byState = Number(hiddenModels.has(a.id)) - Number(hiddenModels.has(b.id))
          if (byState !== 0) return byState
          if (!sortKey) return 0
          const va = sortVal(a, sortKey); const vb = sortVal(b, sortKey)
          const base = typeof va === 'string' ? va.localeCompare(vb) : va - vb
          return base * sortDir
        })
        const enabledCount = models.filter((item) => !hiddenModels.has(item.id)).length
        const maxCtxWindow = Math.max(1, ...models.map((m) => Number(m.contextWindow) || 0))
        return { list: models, hidden: hiddenModels, filtered, shown, enabledCount, maxCtxWindow }
      }, [status?.catalog?.models, status?.modelPreferences?.hidden, modelStateFilter, search, capImages, capReasoning, capLowMult, sortKey, sortDir])
      const memoLogs = React.useMemo(() => {
        const entries = Array.isArray(logReport?.entries) ? logReport.entries : []
        const q = logFilterQuery.trim().toLowerCase()
        const cancelledEntryCount = entries.filter((entry) => entry.errorCode === 'ABORTED' || entry.controlClass === 'cancelled').length
        const shownEntries = entries.filter((entry) => {
          if (logHideCancelled && logFilterState !== 'cancelled' && (entry.errorCode === 'ABORTED' || entry.controlClass === 'cancelled')) return false
          if (logFilterState === 'error' && !(entry.state === 'error' && !entry.controlClass)) return false
          if (logFilterState === 'cancelled' && entry.controlClass !== 'cancelled') return false
          if (logFilterState === 'offload' && entry.controlClass !== 'image-offload') return false
          if (q) {
            // 仅索引轻量元数据，避免对含 256 KiB 采样文本的日志对象执行整包序列化
            const hay = `${entry.id || ''} ${entry.model || ''} ${entry.errorCode || ''} ${entry.state || ''} ${entry.at ? formatTime(entry.at) : ''}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        }).slice().reverse()
        return { entries, cancelledEntryCount, shownEntries }
      }, [logReport?.entries, logFilterQuery, logHideCancelled, logFilterState])
      // 仅在原始 JSON 视图展开时序列化 logReport，避免高达 2 MiB 的日志对象在每次重渲染阻塞主线程
      const logReportJson = React.useMemo(
        () => (logViewRaw && logReport ? JSON.stringify(logReport, null, 2) : ''),
        [logViewRaw, logReport]
      )
      // 缓存用量面板统计派生数据，避免轮询或无关表单输入重复遍历与排序
      const usageDerived = React.useMemo(() => {
        const u = status?.usage ?? {}
        const q = usageQuery
        const totals = q?.totals ?? {
          calls: u.calls ?? 0,
          okCalls: Math.max(0, (u.calls ?? 0) - (status?.logs?.failures ?? 0)),
          errorCalls: status?.logs?.failures ?? 0,
          inputTokens: u.inputTokens ?? 0,
          uncachedInputTokens: u.uncachedInputTokens ?? 0,
          cacheReadTokens: u.cacheReadTokens ?? 0,
          cacheWriteTokens: u.cacheWriteTokens ?? 0,
          outputTokens: u.outputTokens ?? 0
        }
        const inTok = Number(totals.inputTokens) || 0
        const cacheTok = Number(totals.cacheReadTokens) || 0
        const outTok = Number(totals.outputTokens) || 0
        const hitRatio = inTok > 0 ? Math.min(100, Math.round((cacheTok / inTok) * 100)) : 0
        const perModel = Array.isArray(q?.perModel) ? q.perModel : (Array.isArray(u.perModel) ? u.perModel : [])
        const maxModelTok = Math.max(1, ...perModel.map((r) => (Number(r.inputTokens) || 0) + (Number(r.outputTokens) || 0)))
        const buckets = Array.isArray(q?.buckets) ? q.buckets : []
        const recent = Array.isArray(q?.recentCalls) ? q.recentCalls : (Array.isArray(u.recentCalls) ? u.recentCalls : [])
        const bucketVal = (b) => usageChartMode === 'calls' ? (Number(b.calls) || 0) : usageChartMode === 'duration' ? (Number(b.avgDurationMs) || 0) : ((Number(b.inputTokens) || 0) + (Number(b.outputTokens) || 0))
        const maxBucketVal = Math.max(1, ...buckets.map(bucketVal))
        const failRows = Array.isArray(q?.failures)
          ? q.failures.map((f) => [f.errorCode || 'CLI_ERROR', f.count || 0])
          : (() => {
              const m = new Map()
              for (const f of (u.recentFailures ?? [])) {
                const code = f?.errorCode || 'CLI_ERROR'
                m.set(code, (m.get(code) || 0) + 1)
              }
              return [...m.entries()].sort((a, b) => b[1] - a[1])
            })()
        const maxFail = Math.max(1, ...failRows.map(([, n]) => n))
        const failTotal = q ? (totals.errorCalls ?? 0) : (status?.logs?.failures ?? 0)
        const modelOptions = (() => {
          const seen = new Set()
          const list = []
          for (const m of (q?.availableModels ?? [])) { if (m && !seen.has(m)) { seen.add(m); list.push(m) } }
          for (const m of memoModels.list) { if (m?.id && !seen.has(m.id)) { seen.add(m.id); list.push(m.id) } }
          if (usageModel && !seen.has(usageModel)) list.unshift(usageModel)
          return list
        })()
        return { totals, inTok, cacheTok, outTok, hitRatio, perModel, maxModelTok, buckets, recent, maxBucketVal, failRows, maxFail, failTotal, modelOptions }
      }, [status?.usage, status?.logs?.failures, usageQuery, usageChartMode, memoModels.list, usageModel])
      if (props.view === 'summary') return t('intro')
      if (snapshot?.status !== 'ready') return h('div', { className: 'cb-ui', style: { padding: 24, overflowY: 'auto', height: '100%', boxSizing: 'border-box' } }, h(Notice, null, t('feedbackReadOnly')), h(IssueFeedback, { t, region: props.region ?? 'cn', statusUrl, diagnosticsUrl: props.diagnosticsUrl ?? DIAGNOSTICS_PATH, config: {}, active: props.activeRegion !== false }))

      const edit = (key, next) => {
        setDirty(true); clearNotice(); if (key === 'proxyUrl') setNetProbe(null); setDraft((old) => ({ ...old, [key]: next }))
      }
      const commit = async (patch) => {
        const current = typeof form?.getSnapshot === 'function' ? form.getSnapshot() : snapshot
        if (typeof form?.mutate === 'function') {
          await form.mutate(Object.entries(patch).map(([key, next]) => ({ op: 'set', path: [key], value: next })), current?.revision)
        } else {
          for (const [key, next] of Object.entries(patch)) if (!await form.set(key, next)) throw new Error('rejected')
        }
      }
      const save = async () => {
        if (busy || snapshot?.writable === false) return
        setBusy(true); clearNotice()
        try {
          const changed = Object.fromEntries(['cliPath', 'configDir', 'model', 'effort', 'timeoutMs', 'firstByteTimeoutMs', 'maxConcurrency', 'proxyUrl']
            .filter((key) => draft[key] !== undefined && draft[key] !== value[key]).map((key) => [key, draft[key]]))
          if (Object.keys(changed).length) {
            const effTimeout = Object.hasOwn(changed, 'timeoutMs') ? Number(String(changed.timeoutMs).trim()) : Number(value.timeoutMs ?? 300000)
            if (Object.hasOwn(changed, 'timeoutMs')) {
              if (!Number.isSafeInteger(effTimeout) || effTimeout < 15000 || effTimeout > 600000) {
                showError(translate(t, 'preflightFailed', { item: t('timeoutMs'), code: 'PREFLIGHT_TIMEOUT_RANGE' }) + ' ' + guidance('PREFLIGHT_TIMEOUT_RANGE'))
                return
              }
              changed.timeoutMs = effTimeout
            }
            const effFirstByte = Object.hasOwn(changed, 'firstByteTimeoutMs') ? Number(String(changed.firstByteTimeoutMs).trim() || '0') : Number(value.firstByteTimeoutMs ?? 0)
            if (Object.hasOwn(changed, 'firstByteTimeoutMs')) {
              if (!Number.isSafeInteger(effFirstByte) || (effFirstByte !== 0 && (effFirstByte < 15000 || effFirstByte > 600000))) {
                const labelFb = t('firstByteTimeoutLabel')
                showError(translate(t, 'preflightFailed', { item: labelFb, code: 'PREFLIGHT_FIRST_BYTE_TIMEOUT' }) + ' ' + guidance('PREFLIGHT_FIRST_BYTE_TIMEOUT'))
                return
              }
              changed.firstByteTimeoutMs = effFirstByte
            }
            if (effFirstByte > 0 && effFirstByte >= effTimeout) {
              showError(t('firstByteTimeoutConflict'))
              return
            }
            if (Object.hasOwn(changed, 'maxConcurrency')) {
              const mc = Number(String(changed.maxConcurrency).trim() || '0')
              if (!Number.isSafeInteger(mc) || mc < 0 || mc > 32) {
                showError(translate(t, 'preflightFailed', { item: t('maxConcurrency'), code: 'CLI_ERROR' }))
                return
              }
              changed.maxConcurrency = mc
            }
            // Preflight the draft before committing. The server clamps timeoutMs
            // on read, so an invalid value would otherwise be saved silently and
            // only surface as a wrong timeout at request time.
            const response = await fetchBounded(actionUrl, {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
              body: JSON.stringify({ action: 'preflight', cliPath: draft.cliPath, configDir: draft.configDir, timeoutMs: effTimeout, firstByteTimeoutMs: effFirstByte, proxyUrl: draft.proxyUrl }), cache: 'no-store'
            }, 15000)
            if (!response.ok) throw new Error('preflight unavailable')
            const report = await response.json()
            if (!mountedRef.current) return
            if (report && report.ok === false) {
              const failed = (report.checks || []).find((check) => !check.ok) || {}
              const itemLabel = failed.key === 'proxyUrl' ? t('proxyUrlLabel') : failed.key === 'firstByteTimeoutMs' ? t('firstByteTimeoutLabel') : t(['timeoutMs', 'cliPath', 'configDir'].includes(failed.key) ? failed.key : 'cliPath')
              showError(translate(t, 'preflightFailed', { item: itemLabel, code: failed.code || 'CLI_ERROR' }) + (guidance(failed.code) ? ' ' + guidance(failed.code) : ''))
              return
            }
            await commit(changed)
          }
          if (!mountedRef.current) return
          setDirty(false); showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setBusy(false) }
      }
      saveRef.current = save
      // The identity switch is deliberately independent of the advanced connection
      // form: it commits on its own, so it never needs that block expanded or its
      // Save button pressed.
      const saveRewrite = async (next) => {
        if (busy || rewriteBusy || dirty || snapshot?.writable === false) return
        setRewriteBusy(true); clearNotice()
        try {
          await commit({ rewriteClientNames: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, rewriteClientNames: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setRewriteBusy(false) }
      }
      const saveCapture = async (next) => {
        if (busy || captureBusy || dirty || snapshot?.writable === false) return
        setCaptureBusy(true); clearNotice()
        try {
          await commit({ captureRequestSamples: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, captureRequestSamples: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setCaptureBusy(false) }
      }
      const savePref = async (key, next) => {
        if (busy || prefBusy || dirty || snapshot?.writable === false) return
        setPrefBusy(true); clearNotice()
        try {
          await commit({ [key]: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, [key]: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setPrefBusy(false) }
      }
      // A balance belongs to one row. Reading it never changes settings, so the
      // request carries the row's account id and the answer is stored under that id.
      const quotaAction = async (name, accountId) => {
        const key = accountId || 'legacy'
        if (quotaBusy[key]) return
        const seq = nextQuotaSeq(key)
        setQuotaBusy((current) => ({ ...current, [key]: true })); clearNotice()
        setQuotaNotes((current) => ({ ...current, [key]: null }))
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, accountId: accountId ?? null }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current || quotaSeq.current[key] !== seq) return
          if (!result || result.ok !== true) {
            const code = typeof result?.code === 'string' ? result.code : ''
            setQuotaNotes((current) => ({
              ...current,
              [key]: { tone: 'bad', text: code && guidance(code) ? guidance(code) : (typeof result?.message === 'string' && result.message ? result.message : t('quotaFailed')) }
            }))
            if (name !== 'quotaPoll') setQuotaUrls((current) => ({ ...current, [key]: '' }))
            return
          }
          if (result.balance) setBalances((current) => ({ ...current, [key]: result.balance }))
          if (name === 'quotaStart') {
            const url = typeof result.url === 'string' ? result.url : ''
            setQuotaUrls((current) => ({ ...current, [key]: url }))
            if (url) showInfo(t('quotaAuthorizeHint')); else showError(t('quotaUnavailable'))
          } else if (name === 'quotaDisconnect') {
            setQuotaUrls((current) => ({ ...current, [key]: '' })); showOk(t('quotaDisconnected'))
          } else {
            setQuotaUrls((current) => ({ ...current, [key]: '' }))
            setQuotaNotes((current) => ({
              ...current,
              [key]: { tone: 'ok', text: translate(t, 'quotaRefreshedAt', { time: formatTime(Date.now()) }) }
            }))
          }
        } catch {
          if (mountedRef.current && quotaSeq.current[key] === seq) showError(t('quotaFailed'))
        } finally {
          if (mountedRef.current) setQuotaBusy((current) => { const next = { ...current }; delete next[key]; return next })
        }
      }
      const postAction = async (name, extra) => {
        const response = await fetchBounded(actionUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
          body: JSON.stringify({ action: name, ...extra }), cache: 'no-store'
        }, name === 'refreshModels' ? 55000 : 25000)
        const result = await response.json()
        if (!response.ok || !isStatus(result)) {
          const failure = new Error(typeof result?.message === 'string' ? result.message : 'action unavailable')
          failure.code = result?.error
          throw failure
        }
        if (mountedRef.current) applyStatus(result)
        return result
      }
      const toggleModelBatch = async (ids, enabled, record = true) => {
        if (action || dirty || !ids.length) return
        setAction('modelVisibility'); clearNotice()
        try {
          await postAction('setModelVisibility', { ids, enabled })
          if (!mountedRef.current) return
          setSelectedIds(new Set())
          if (record) setLastBatch({ ids: [...ids], enabled })
          showOk(translate(t, 'batchSaved', { count: ids.length }))
        } catch (error) { if (mountedRef.current) showError(error?.code === 'MODEL_VISIBILITY_LAST' ? t('modelVisibilityLast') : t('modelVisibilityFailed')) } finally { if (mountedRef.current) setAction('') }
      }
      // Undo reverses the last batch without recording a new one, so the button
      // disappears after use instead of offering an endless redo loop.
      const undoBatch = async () => {
        if (!lastBatch || action || dirty) return
        const { ids, enabled } = lastBatch
        setLastBatch(null)
        await toggleModelBatch(ids, !enabled, false)
      }
      const toggleModel = (id, enabled) => toggleModelBatch([id], enabled)
      const toggleSelection = (id, checked) => setSelectedIds((old) => {
        const next = new Set(old)
        if (checked) next.add(id); else next.delete(id)
        return next
      })
      const selectShownModels = () => setSelectedIds((old) => new Set([...old, ...shown.map((item) => item.id)]))
      const deselectShownModels = () => setSelectedIds((old) => {
        const next = new Set(old)
        for (const item of shown) next.delete(item.id)
        return next
      })
      const toggleSelectedModels = (enabled) => toggleModelBatch(selectedModels.map((item) => item.id), enabled)
      const refreshModels = async () => {
        if (action || dirty) return
        setAction('refreshModels'); clearNotice()
        try {
          const result = await postAction('refreshModels')
          if (!mountedRef.current) return
          if (result.catalog?.errorMessage) showError(result.catalog.errorMessage)
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }
      const setup = async () => {
        if (action || dirty || snapshot?.writable !== true) return
        setAction('setup'); clearNotice()
        try {
          let result = await postAction('setup')
          let attempts = 0
          while (mountedRef.current && ['detecting', 'installing'].includes(result.setup?.state) && attempts++ < 400) {
            if (!await sleepBounded(1500) || !mountedRef.current) return
            const response = await fetchBounded(statusUrl, { cache: 'no-store' }, 15000)
            result = await response.json()
            if (!mountedRef.current) return
            if (!response.ok || !isStatus(result)) throw new Error('status unavailable')
            applyStatus(result)
          }
          if (!mountedRef.current) return
          if (result.setup?.state !== 'ready' || !result.setup.path) {
            showError(result.setup?.message || t('actionFailed')); return
          }
          try {
            await commit({ cliPath: result.setup.path })
            if (!mountedRef.current) return
            setDraft((old) => ({ ...old, cliPath: result.setup.path }))
          } catch { if (mountedRef.current) showError(t('saveFailed')); return }
          const refreshed = await postAction('refreshModels')
          if (!mountedRef.current) return
          if (refreshed.catalog?.errorMessage) showError(refreshed.catalog.errorMessage)
          else showOk(translate(t, 'setupReady', { version: result.setup.version }))
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }
      const checkCli = async () => {
        if (checking || action || dirty) return
        setChecking(true)
        try {
          const response = await fetchBounded(`${statusUrl}?checkCli=1`, { cache: 'no-store' }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) throw new Error('status unavailable')
          applyStatus(result)
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setChecking(false) }
      }
      const probeNetwork = async () => {
        if (netProbeBusy || action) return
        setNetProbeBusy(true); clearNotice()
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: 'probeNetwork', proxyUrl: draft.proxyUrl ?? '' }),
            cache: 'no-store'
          }, 25000)
          const result = await response.json().catch(() => null)
          if (!mountedRef.current) return
          if (!response.ok || !result || typeof result !== 'object') throw new Error('probe failed')
          setNetProbe({ ...result, checkedAt: Date.now() })
        } catch {
          if (mountedRef.current) setNetProbe({ ok: false, code: 'PROBE_FAILED', message: t('probeNetworkFailed'), checkedAt: Date.now() })
        } finally {
          if (mountedRef.current) setNetProbeBusy(false)
        }
      }
      const copyLogin = async () => {
        try { await navigator.clipboard.writeText(status.loginCommand); showOk(t('copied')) }
        catch { showInfo(t('loginHelp')) }
      }
      const accountAction = async (name, id, extra) => {
        if (action || dirty || snapshot?.writable !== true) return
        setAction('accounts'); clearNotice()
        try {
          const response = await fetchBounded(props.accountsUrl ?? ACCOUNTS_PATH, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, ...(name === 'rotation' ? {} : { id }), ...extra }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) { showError(typeof result.message === 'string' ? result.message : t('actionFailed')); return }
          applyStatus(result); setConfirmAccountRemoval('')
          if (name === 'remove') { clearAccountUiCache(id); showOk(t('accountRemoved')) }
          if (name === 'prepareLogin') showOk(t('accountAdded'))
          if (name === 'rotation') showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }
      // Adding an account is one click: the row is created with a placeholder
      // name, the official sign-in command is generated at once, and the CLI's
      // own login record supplies the real account name afterwards.
      const postAccounts = async (body) => {
        try {
          const response = await fetchBounded(props.accountsUrl ?? ACCOUNTS_PATH, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify(body), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return null
          if (!response.ok || !isStatus(result)) { showError(typeof result.message === 'string' ? result.message : t('actionFailed')); return null }
          applyStatus(result)
          return result
        } catch { if (mountedRef.current) showError(t('actionFailed')); return null }
      }
      const addAccount = async () => {
        if (action || dirty || readOnly || !status?.accounts || status.accounts.storageError) return
        const taken = new Set((status.accounts.accounts ?? []).map((item) => item.label))
        let index = 1
        while (taken.has(translate(t, 'accountAutoLabel', { count: index })) && index < 99) index += 1
        const label = translate(t, 'accountAutoLabel', { count: index })
        setAction('accounts'); clearNotice(); setAddStep('started')
        try {
          const added = await postAccounts({ action: 'add', label })
          if (!mountedRef.current) return
          if (!added) { setAddStep(''); return }
          const created = (added.accounts?.accounts ?? []).find((item) => item.label === label)
          if (!created) { showError(t('actionFailed')); setAddStep(''); return }
          setPendingAdd(created.id)
          const prepared = await postAccounts({ action: 'prepareLogin', id: created.id })
          if (!mountedRef.current) return
          if (!prepared) { setAddStep(''); setPendingAdd('') }
        } finally { if (mountedRef.current) setAction('') }
      }
      const confirmAccountLogin = async () => {
        if (action || readOnly) return
        setAction('accounts')
        try {
          const response = await fetchBounded(`${statusUrl}?checkCli=1`, { cache: 'no-store' }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) { showError(t('actionFailed')); return }
          applyStatus(result)
          const row = (result.accounts?.accounts ?? []).find((item) => item.id === pendingAdd)
          if (row?.credentialsPresent) { showOk(t('accountAdded')); setAddStep(''); setPendingAdd('') }
          else showInfo(t('accountLoginNotYet'))
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }
      // Cancelling discards the placeholder row, unless the official login already
      // succeeded: then the row is real and only the panel closes.
      const cancelAdd = async () => {
        const id = pendingAdd
        const signedIn = Boolean((status?.accounts?.accounts ?? []).find((item) => item.id === id)?.credentialsPresent)
        setAddStep(''); setPendingAdd('')
        if (id && !signedIn) {
          const removed = await postAccounts({ action: 'remove', id })
          if (removed && mountedRef.current) clearAccountUiCache(id)
        }
      }
      // One figure of the credit panel: the number in a monospace face so two
      // accounts can be compared at a glance, with the unit pushed to the side.
      const readOnly = snapshot?.status !== 'ready' || snapshot?.writable !== true
      // Localised fix for an error code, from the shared guidance table. A missing
      // key falls back to '' rather than leaking the raw 'fix_CODE' lookup key.
      const guidance = React.useCallback((code) => {
        if (!code) return ''
        const key = 'fix_' + code
        const text = t(key)
        return text === key ? '' : text
      }, [t])
      const onCopyLogOk = React.useCallback(() => showOk(t('copied')), [t])
      const onCopyLogFail = React.useCallback(() => showError(t('actionFailed')), [t])
      // Card geometry follows the reference explainer: one hairline card, a head
      // separated by a rule, a padded body and a single radius. Colours stay on the
      // host tokens so dark mode keeps working.
      const ACCT = {
        card: { border: `1px solid ${T_LINE}`, borderRadius: 8, overflow: 'hidden', minWidth: 0 },
        head: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: `1px solid ${T_LINE}`, flexWrap: 'wrap' },
        title: { fontSize: 13.5, fontWeight: 600, letterSpacing: '-.01em', color: T_TEXT, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        body: { padding: '12px 14px 14px', display: 'grid', gap: 10 },
        row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px' },
        label: { fontSize: 11.5, color: T_MUTED, whiteSpace: 'nowrap' },
        value: { fontSize: 15, fontWeight: 600, color: T_TEXT, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' },
        meta: { fontSize: 12, color: T_MUTED },
        callout: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 6, background: T_SUBTLE, boxShadow: `inset 2px 0 0 ${T_MUTED}` }
      }
      // Credits of the account the page is about. A row without a usable credential
      // says why instead of showing 0 / 0, which would read as an exhausted account.
      // The package breakdown is one fold wherever credits are shown: under the three
      // figures on the current card, and under the account's own line on a row.
      // Disconnecting lives inside it and only for a device grant -- a CLI sign-in
      // is the CLI's business, not ours to revoke.
      const creditPackages = (key, align = 'end') => {
        const bal = balances[key]
        if (!bal || !bal.available) return null
        const busy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const packages = bal.packages ?? []
        const side = align === 'end' ? 'right' : 'left'
        if (!packages.length) return h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: side } }, t('quotaEmpty'))
        return h('details', { style: { width: '100%' } },
          h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED, textAlign: side } }, translate(t, 'quotaPackages', { count: packages.length })),
          h('div', { style: { display: 'grid', gap: 4, marginTop: 6 } },
            ...packages.map((item, index) => {
              const pTotal = Number(item.total) || 0
              const pRemain = Math.max(0, Number(item.remain) || 0)
              const pPct = pTotal > 0 ? Math.min(100, Math.round((pRemain / pTotal) * 100)) : 0
              const expMs = item.expireAt ? (typeof item.expireAt === 'number' ? item.expireAt : Date.parse(item.expireAt)) : NaN
              const daysLeft = Number.isFinite(expMs) ? Math.ceil((expMs - Date.now()) / 86400000) : null
              const expUrgent = daysLeft !== null && daysLeft <= 7
              return h('div', { key: (item.name || 'pkg') + index, style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED, borderTop: `1px solid ${T_LINE}`, paddingTop: 6 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('span', { style: { color: T_TEXT, fontWeight: 500 } }, item.name),
                  h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, pRemain + ' / ' + pTotal),
                  Number.isFinite(expMs) ? h('span', { style: { color: expUrgent ? T_WARN : T_MUTED, fontWeight: expUrgent ? 600 : 400 } },
                    translate(t, 'quotaExpire', { time: formatTime(expMs) }) + (daysLeft !== null && daysLeft >= 0 ? translate(t, 'quotaDaysLeft', { days: daysLeft }) : '')) : null),
                pTotal > 0 ? h('div', { style: { height: 4, borderRadius: 2, background: T_SOFT, overflow: 'hidden' } },
                  h('div', { style: { width: `${pPct}%`, height: '100%', borderRadius: 2, background: pPct < 10 ? T_DANGER : pPct < 30 ? T_WARN : T_ACCENT } })) : null)
            }),
            bal.source === 'device' ? h('button', { type: 'button', disabled: busy, style: { ...buttonStyle, justifySelf: 'start', marginTop: 4 }, onClick: () => quotaAction('quotaDisconnect', accountId) }, t('quotaDisconnect')) : null))
      }
      const creditPanel = (key, { showPackages = true } = {}) => {
        const bal = balances[key]
        const busy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const safeOfficialHome = typeof bal?.officialHome === 'string' && /^https:\/\//iu.test(bal.officialHome) ? bal.officialHome : (props.officialHome ?? 'https://www.codebuddy.cn')
        const official = h(SafeExternalLink, { href: safeOfficialHome, style: { fontSize: 12, color: T_BRAND, textDecoration: 'none', whiteSpace: 'nowrap' } }, `${t('openHome')} ↗`)
        if (!bal) return h('div', { 'aria-label': t('quotaLoading'), style: { display: 'grid', gap: 6, width: '100%', minWidth: 160 } },
          h(Skeleton, { height: 28 }),
          h(Skeleton, { height: 8, width: '72%' }))
        if (!bal.available) {
          const url = quotaUrls[key]
          // For the default CLI login the identity line above already states the reason,
          // so repeating the same sentence on the right only made one row say it twice.
          const identityExplains = key === 'legacy' && String(bal.code ?? '').startsWith('CLI_CREDENTIAL_')
          // The authorisation URL comes from upstream and can name the other region's
          // sign-in page. The link is still offered, but a domestic page must not look
          // like an international one without saying so.
          const regionHostRe = (props.region ?? 'cn') === 'intl' ? /(?:^|\.)(?:workbuddy|codebuddy)\.ai$/iu : /(?:^|\.)(?:workbuddy|codebuddy)\.cn$/iu
          let foreignLink = false
          if (url) {
            try { foreignLink = !regionHostRe.test(new URL(String(url)).hostname) } catch { foreignLink = true }
          }
          return h('div', { style: { display: 'grid', gap: 6, justifyItems: 'end', maxWidth: 360 } },
            identityExplains ? null : h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: 'right' } }, guidance(bal.code ?? 'QUOTA_NOT_AUTHORIZED') || t('quotaNotAuthorized')),
            url ? h('div', { style: { display: 'grid', gap: 6, justifyItems: 'end' } },
              h('code', { style: { overflowWrap: 'anywhere', fontSize: 11.5, textAlign: 'right' } }, url),
              foreignLink ? h('span', { style: { fontSize: 11.5, color: T_WARN, textAlign: 'right' } }, t('quotaAuthForeignRegion')) : null,
              h('div', { style: rowStyle },
                h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: async () => { try { await navigator.clipboard.writeText(url); showOk(t('copied')) } catch { showError(t('quotaFailed')) } } }, t('copyAuthLink')),
                h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => quotaAction('quotaPoll', accountId) }, busy ? t('saving') : t('quotaCompleteAuth')))) : null,
            // One action per state: while a link is outstanding the row only offers the
            // official site here, so \"I have authorised\" never appears twice.
            h('div', { style: rowStyle },
              url ? null : h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => quotaAction('quotaStart', accountId) }, busy ? t('saving') : t('quotaAuthorize')),
              official))
        }
        const qTotal = Number(bal.total) || 0
        const qRemain = Math.max(0, Number(bal.remain) || 0)
        const qPct = qTotal > 0 ? Math.min(100, Math.round((qRemain / qTotal) * 100)) : 0
        const barBg = qPct < 10 ? T_DANGER : qPct < 30 ? T_WARN : T_ACCENT
        return h('div', { style: { display: 'grid', gap: 9, width: '100%', minWidth: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', width: '100%' } },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
              h('span', { style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 23, fontWeight: 600, color: T_TEXT, fontVariantNumeric: 'tabular-nums', letterSpacing: '-.025em', lineHeight: 1.1 } }, String(bal.remain ?? 0)),
              h('span', { style: { fontSize: 11.5, color: T_MUTED } }, `${t('quotaUnit')} · ${t('quotaRemain')}`)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: T_MUTED, fontVariantNumeric: 'tabular-nums', flexWrap: 'wrap' } },
              h('span', null, `${t('quotaTotal')} `, h('strong', { style: { color: T_TEXT, fontWeight: 500 } }, String(bal.total ?? 0))),
              h('span', { style: { opacity: .45 } }, '/'),
              h('span', null, `${t('quotaUsed')} `, h('strong', { style: { color: T_TEXT, fontWeight: 500 } }, String(bal.used ?? 0))))),
          qTotal > 0 ? h('div', { title: `${qPct}%`, style: { width: '100%', height: 5, borderRadius: 3, background: T_SOFT, overflow: 'hidden' } },
            h('div', { style: { width: `${qPct}%`, height: '100%', borderRadius: 3, background: barBg, transition: 'width .2s ease-out' } })) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', width: '100%' } },
            h('span', { style: { fontSize: 12, color: T_MUTED } },
              `${qTotal > 0 ? translate(t, 'quotaPctLeft', { pct: qPct }) : ''}${t(bal.source === 'cli' ? 'quotaSourceCli' : 'quotaSourceDevice')}`),
            official),
          showPackages ? creditPackages(key) : null)
      }
      const usageLine = (account) => account
        ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountUsage', { calls: account.usage?.calls || 0, input: account.usage?.inputTokens || 0, output: account.usage?.outputTokens || 0, cancelled: account.usage?.cancelledRequests || 0, offloads: account.usage?.imageOffloadRequests || 0, images: account.usage?.offloadImagesRequested || 0, history: account.usage?.historyOffloadedImages || 0 }))
        : null
      const lastUsedLine = (account) => account?.lastUsedAt
        ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'lastUsed', { time: formatTime(account.lastUsedAt) }))
        : null
      // The note for the native build points at the one control that can change the
      // entry, so it is a shortcut instead of a dead-end warning.
      const revealCliPath = () => {
        setActiveSection('connection')
        const scope = document.querySelector(`[data-region="${props.region ?? 'cn'}"]`) || document
        const panel = scope.querySelector('[data-cli-advanced]')
        if (panel) panel.open = true
        scheduleTimer(() => {
          const input = scope.querySelector('[data-cli-path]')
          if (!input) return
          input.scrollIntoView({ block: 'center' })
          input.focus()
        }, 80)
      }
      const copyLoginCommand = async (command) => {
        try { await navigator.clipboard.writeText(command); showOk(t('copied')) } catch { showInfo(t('loginHelp')) }
      }
      // Everything the page renders is derived once, so the summary strip, the current
      // card and the list can never disagree about which account is in use.
      const accountState = status?.accounts
      const accountRows = Array.isArray(accountState?.accounts) ? accountState.accounts : []
      const currentAccount = accountRows.find((item) => item.id === (accountState?.selectedId ?? null)) ?? null
      // A sign-in command is a repair path, so the current card only offers one while
      // its account still has no usable credential.
      const currentSignedIn = currentAccount ? currentAccount.credentialsPresent === true : false
      const currentKey = currentAccount ? currentAccount.id : 'legacy'
      // The CLI's own record names the account; the stored label is only the
      // placeholder shown before anyone has signed in.
      const currentLabel = currentAccount ? (currentAccount.identity?.nickname || currentAccount.label) : (props.region === 'intl' ? '—' : t('accountDefaultAccount'))
      const currentIdentity = currentAccount ? currentAccount.identity : accountState?.defaultLogin
      const currentIdentityCode = currentAccount ? currentAccount.identityCode : accountState?.defaultLogin?.code
      const signedInCount = (props.region === 'intl' ? 0 : (accountState?.defaultLogin?.present && accountState?.defaultLogin?.code === '' ? 1 : 0)) + accountRows.filter((item) => item.credentialsPresent).length
      // The international build exposes no default account at all: with no isolated
      // account selected it says that plainly instead of presenting the shared
      // machine-wide record, which can only ever belong to one region.
      const noDefaultHere = props.region === 'intl' && !currentAccount
      const currentBalance = balances[currentKey]
      const pendingRow = pendingAdd ? accountRows.find((item) => item.id === pendingAdd) ?? null : null
      const addCommand = pendingRow?.loginCommand || ''
      const rotationOn = (status?.rotation ?? 'off') === 'quota'
      const summaryCells = [
        ['cb-account-current', 'accountSummaryCurrent', currentLabel, true],
        ['cb-account-list', 'accountSummarySigned', `${signedInCount} / ${accountRows.length + (props.region === 'intl' ? 0 : 1)}`, true],
        ['cb-account-current', 'quotaRemain', !noDefaultHere && currentBalance?.available ? translate(t, 'accountCreditsLeft', { credits: currentBalance.remain ?? 0 }) : '—', !noDefaultHere && Boolean(currentBalance?.available)],
        ['cb-rewrite', 'accountSummaryRotation', rotationOn ? t('accountOn') : t('accountOff'), rotationOn]
      ]
      // Identity of a row, as the CLI itself recorded it. Only shown when the record
      // could be read; an unreadable record is reported by code, never guessed.
      const identityLine = (identity, code) => {
        if (!identity) return null
        if (identity.present && code === '') {
          return h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountIdentity', {
            nickname: identity.nickname || t('sizeUnknown'),
            uid: identity.uid ? identity.uid.slice(0, 8) : t('sizeUnknown'),
            time: identity.expiresAt ? formatTime(identity.expiresAt) : t('sizeUnknown')
          }))
        }
        // This line carries two placeholders, so it must be interpolated rather than
        // looked up verbatim; the English wording orders them the other way round, so
        // the values are passed by name.
        if (code === 'CLI_CREDENTIAL_FOREIGN_REGION') {
          return h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountIdentityFOREIGN_REGION', {
            nickname: identity.nickname || t('sizeUnknown'),
            domain: identity.domain || t('sizeUnknown')
          }))
        }
        return h('span', { style: { fontSize: 12, color: T_MUTED } }, t(code ? 'accountIdentity' + code.replace('CLI_CREDENTIAL_', '') : 'accountNoCredential'))
      }
      // The numbers are identical whether the call succeeded or never left, so a
      // refresh reports itself: time on success, the reason on failure.
      const quotaNoteLine = (key) => {
        const note = quotaNotes[key]
        if (!note) return null
        return h('span', { style: { fontSize: 12, color: note.tone === 'bad' ? T_WARN : T_MUTED } }, note.text)
      }
      const rowStatus = (account) => account.pathError ? t('accountPathError')
        : account.credentialsPresent ? t('accountStatusSignedIn')
          : t('accountNoCredential')
      // An account row is laid out exactly like the current account card: who it is
      // on the left, its credits and its actions on the right. The default CLI login
      // is a row of its own whenever another account is in use, so switching back
      // never needs a control somewhere else.
      // One button refreshes every account, so the rows carry no refresh of their
      // own; each row still reports its own outcome under its figures.
      const refreshAll = async () => {
        // Only rows with a usable credential have credits to read; an unsigned
        // account would just answer "not authorised" on every press.
        const targets = []
        const everyday = accountState?.defaultLogin
        if (props.region !== 'intl' && everyday?.present && everyday.code === '') targets.push(null)
        for (const account of accountRows) if (account.credentialsPresent === true) targets.push(account.id)
        await Promise.all(targets.map((id) => quotaAction('quotaRefresh', id)))
      }
      const accountDisplayName = (key) => {
        if (!key || key === 'legacy') return accountState?.defaultLogin?.nickname || t('accountDefaultAccount')
        const matched = accountRows.find((r) => r.id === key)
        return matched?.identity?.nickname || matched?.label || String(key).slice(0, 8)
      }
      const runMaintenance = async (kind, payload = { all: true }) => {
        if (maintBusy) return
        setMaintBusy(kind)
        clearNotice()
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: kind, ...payload }),
            cache: 'no-store'
          }, 120000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok) { showError(typeof result?.message === 'string' ? result.message : t('actionFailed')); return }
          let summary = ''
          if (result?.results && typeof result.results === 'object' && Object.keys(result.results).length > 0) {
            const entries = Object.entries(result.results)
            let okCount = 0
            let failCount = 0
            const lines = []
            for (const [acctKey, item] of entries) {
              const rec = item?.checkin || item?.keepalive
              const ok = Boolean(item?.ok)
              if (ok) okCount += 1
              else failCount += 1
              const msg = rec?.message || item?.message || (ok ? 'OK' : (item?.code || t('actionFailed')))
              lines.push(`${ok ? '✓' : '✗'} ${accountDisplayName(acctKey)}：${msg}`)
            }
            const head = translate(t, 'maintBatchHead', { ok: okCount, fail: failCount })
            summary = `${head}\n${lines.join('\n')}`
          } else {
            const rec = result?.checkin || result?.keepalive
            summary = rec?.message || result?.message || (result?.ok ? 'OK' : (result?.error || t('actionFailed')))
          }
          const msgText = translate(t, kind === 'checkin' ? 'checkinDone' : 'keepaliveDone', { msg: summary })
          if (result?.ok === false) showError(msgText); else showOk(msgText)
          // Trigger fresh status poll so maintenance badges update immediately
          try {
            const st = await fetchBounded(statusUrl, { cache: 'no-store' }, 15000).then((r) => r.ok ? r.json() : null)
            if (mountedRef.current && isStatus(st)) applyStatus(st)
          } catch { /* ignore */ }
        } catch {
          if (mountedRef.current) showError(t('actionFailed'))
        } finally {
          if (mountedRef.current) setMaintBusy('')
        }
      }
      const maintBadgeLine = (key) => {
        const ck = status?.maintenance?.checkin?.[key]
        const ka = status?.maintenance?.keepalive?.[key]
        if (!ck && !ka) return null
        return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: T_MUTED } },
          ck ? h(Chip, { tone: ck.ok ? (ck.notRecorded ? 'plain' : 'ok') : 'warn' }, ck.message || (ck.ok ? 'OK' : ck.code)) : null,
          ka ? h(Chip, { tone: ka.ok ? 'plain' : 'warn' }, ka.message || (ka.ok ? 'OK' : ka.code)) : null)
      }
      const creditActions = (key, buttons) => h('div', { style: { display: 'grid', gap: 8, justifyItems: 'stretch', minWidth: 0 } },
        creditPanel(key, { showPackages: false }),
        quotaNoteLine(key),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' } }, buttons))
      // A row without a usable credential has nothing to read, so it shows its own
      // actions only: a credits panel would sit there saying "reading" for ever.
      const rowBlock = (key, title, statusText, detail, buttons, withCredits = true, rowIdentity = null, rowIdentityCode = '') => {
        const cleanSigned = rowIdentity?.present && rowIdentityCode === ''
        return h('div', {
          key,
          style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', alignItems: 'start', gap: 18, padding: '14px', borderTop: `1px solid ${T_LINE}` }
        },
          h('div', { style: { display: 'grid', gap: 8, minWidth: 0 } },
            cleanSigned
              ? h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('strong', { style: { fontSize: 16, fontWeight: 700, color: T_TEXT, lineHeight: 1.3 } }, rowIdentity.nickname || title),
                  h(Chip, { tone: 'ok' }, t('accountStatusSignedIn'))),
                h('span', { style: { fontSize: 12, color: T_MUTED, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } },
                  `${rowIdentity.uid ? rowIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${rowIdentity.expiresAt ? formatTime(rowIdentity.expiresAt) : t('sizeUnknown')}`))
              : h('strong', { style: ACCT.title }, title),
            statusText ? h('span', { style: ACCT.meta }, statusText) : null,
            detail,
            maintBadgeLine(key),
            withCredits && balances[key]?.available ? creditPackages(key, 'start') : null),
          withCredits
            ? creditActions(key, buttons)
            : h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' } }, buttons))
      }
      const otherRows = []
      // The overview holds the everyday login beside the isolated accounts, in both
      // regions: the two pages are required to read the same, so nothing here is gated
      // on region.
      if (currentAccount && props.region !== 'intl') {
        const defId = accountState?.defaultLogin
        const defClean = defId?.present && defId.code === ''
        otherRows.push(rowBlock('legacy', t('accountDefaultAccount'),
          accountState?.defaultAccountId ? (defId?.present ? null : t('accountNoCredential')) : t('accountDefaultEmpty'),
          h(React.Fragment, null,
            !defClean && defId?.present ? identityLine(defId, defId.code) : null),
          [h('button', { key: 'use', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly || !!accountState?.storageError, onClick: () => accountAction('select', null) }, t('accountUse'))],
          true, defId, defId?.code ?? ''))
      }
      for (const account of accountRows) {
        if (currentAccount && account.id === currentAccount.id) continue
        // The account being added is shown by the add panel until it is signed in.
        if (addStep && pendingAdd === account.id) continue
        const signedIn = account.credentialsPresent === true
        const cleanSigned = signedIn && account.identity?.present && (account.identityCode ?? '') === ''
        const buttons = [h('button', { key: 'use', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly || account.pathError, onClick: () => accountAction('select', account.id) }, t('accountUse'))]
        if (renamingId === account.id) {
          const commitRename = async () => { if (!renameDraft.trim() || action || readOnly) return; await accountAction('rename', account.id, { label: renameDraft.trim() }); if (!mountedRef.current) return; setRenamingId(''); setRenameDraft('') }
          buttons.push(h(InlineRename, {
            key: 'rename-form',
            value: renameDraft,
            onChange: setRenameDraft,
            onSave: commitRename,
            onCancel: () => { setRenamingId(''); setRenameDraft('') },
            placeholder: account.label,
            ariaLabel: t('accountLabel'),
            saveLabel: t('renameSaveBtn'),
            cancelLabel: t('renameCancelBtn'),
            disabled: !!action || readOnly
          }))
        } else {
          buttons.push(h('button', { key: 'rename', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(account.id); setRenameDraft(account.label || '') } }, t('renameBtn')))
        }
        if (confirmAccountRemoval === account.id) {
          buttons.push(h('button', { key: 'confirm', type: 'button', style: dangerButtonStyle, disabled: !!action || readOnly, onClick: () => accountAction('remove', account.id) }, t('accountConfirmRemove')))
          buttons.push(h('button', { key: 'cancel', type: 'button', style: buttonStyle, onClick: () => setConfirmAccountRemoval('') }, t('accountCancel')))
        } else {
          buttons.push(h('button', { key: 'remove', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly || account.activeCalls > 0, onClick: () => { setRenamingId(''); setRenameDraft(''); setConfirmAccountRemoval(account.id) } }, t('accountRemove')))
        }
        // A signed-in account states who it is and what it used; the sign-in command
        // is a repair path, so it only appears while there is no usable credential.
        otherRows.push(rowBlock(account.id, account.identity?.nickname || account.label,
          account.exhaustedUntil ? translate(t, 'accountExhausted', { time: formatTime(account.exhaustedUntil) }) : signedIn ? null : rowStatus(account),
          h(React.Fragment, null,
            signedIn && !cleanSigned ? identityLine(account.identity, account.identityCode) : null,
            signedIn ? null : h('div', { style: { display: 'grid', gap: 8 } },
              h('button', { type: 'button', style: { ...buttonStyle, justifySelf: 'start' }, disabled: !!action || dirty || readOnly || account.pathError, onClick: () => accountAction('prepareLogin', account.id) }, t('accountPrepare')),
              account.loginCommand ? h('code', { style: { overflowWrap: 'anywhere', fontSize: 12 } }, account.loginCommand) : null,
              account.loginCommand ? h('button', { type: 'button', style: { ...buttonStyle, justifySelf: 'start' }, onClick: () => copyLoginCommand(account.loginCommand) }, t('copyLogin')) : null)),
          buttons, signedIn, signedIn ? account.identity : null, account.identityCode ?? ''))
      }

      const logRequest = async (name) => {
        const response = await fetchBounded(props.diagnosticsUrl ?? DIAGNOSTICS_PATH, name ? {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
          body: JSON.stringify({ action: name }), cache: 'no-store'
        } : { cache: 'no-store' }, 25000)
        const result = await response.json()
        if (!response.ok) throw new Error('logs unavailable')
        return result
      }
      const logAction = async (name) => {
        const seq = ++logSeq.current
        setLogBusy(true); clearNotice()
        try {
          if (name === 'view') {
            const next = await logRequest()
            if (mountedRef.current && logSeq.current === seq) setLogReport(next)
          } else if (name === 'preview') {
            const next = await logRequest('exportDetailedLogs')
            if (mountedRef.current && logSeq.current === seq) setLogReport(next)
          } else if (name === 'exportLogs' || name === 'exportDetailedLogs') {
            const report = await logRequest(name)
            if (!mountedRef.current) return
            const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' }))
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = `dsh-codebuddy-${props.region ?? 'cn'}-${name === 'exportLogs' ? 'basic' : 'detailed'}-${Date.now()}.json`
            document.body.appendChild(anchor); anchor.click(); anchor.remove()
            scheduleTimer(() => URL.revokeObjectURL(url), 5000)
            showOk(t('logsExported'))
          } else {
            const result = await logRequest(name)
            if (!isStatus(result)) throw new Error('invalid status')
            if (!mountedRef.current) return
            applyStatus(result)
            if (name === 'clearLogs') { setLogReport(null); setConfirmClear(false) }
          }
        } catch {
          if (mountedRef.current && logSeq.current === seq) showError(t('logsFailed'))
        } finally {
          if (mountedRef.current && logSeq.current === seq) setLogBusy(false)
        }
      }
      // Mockup field row: fixed label column on the left, value area on the right.
      const label = (key, control, hintText = '') => h('label', { key, style: fieldRowStyle },
        h('span', { style: fieldLabelStyle }, t(key)),
        h('div', { style: hintText ? { ...fieldValueStyle, display: 'grid', gap: 4 } : fieldValueStyle },
          control,
          hintText ? h('span', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45 } }, hintText) : null))
      const textInput = (key, valueType = 'text', extra = {}) => label(key, h('input', {
        type: valueType, value: draft[key] ?? '',
        disabled: busy || !!action || readOnly,
        onChange: (event) => edit(key, event.target.value),
        spellCheck: false, style: inputStyle(), ...extra
      }))
      const catalog = status?.catalog
      const models = memoModels.list
      const hiddenModels = memoModels.hidden
      const selectedModels = models.filter((item) => selectedIds.has(item.id))
      const selectedModel = models.find((item) => item.id === (draft.model || catalog?.currentModelId))
      const efforts = selectedModel?.efforts ?? []
      const enabledCount = memoModels.enabledCount
      const filtered = memoModels.filtered
      const maxCtxWindow = memoModels.maxCtxWindow
      const shown = memoModels.shown
      const lastCall = status?.usage?.lastCall
      const streamNote = details => translate(t, 'streamDetail', {
        reason: details.streamReason ?? t('unknown'), phase: details.streamPhase ?? t('unknown'), index: details.frameIndex ?? t('unknown'),
        total: details.totalFrames ?? t('unknown'), bytes: details.frameBytes ?? t('unknown'), init: details.initCount ?? t('unknown'),
        final: details.finalResultCount ?? t('unknown'), last: details.lastFrameClass ?? t('unknown'), origin: details.terminationInitiator ?? t('unknown'),
        closed: details.closeObserved ?? t('unknown'), deadline: details.deadlineReached ?? t('unknown')
      })
      const nativeNote = details => translate(t, 'nativeDetail', { present: details.hasStructuredOutput ?? t('unknown'), type: details.structuredOutputType ?? t('unknown'), valid: details.resultTypeValid ?? t('unknown'), subtype: details.finalSubtypeClass ?? t('unknown') })
      const sizeValue = value => Number.isSafeInteger(value) && value >= 0 ? value : t('sizeUnknown')
      const budgetNote = details => ['envelope', 'cli-input'].includes(details?.requestLimitStage) ? translate(t, 'budgetDetail', {
        stage: t(details.requestLimitStage === 'envelope' ? 'budgetEnvelope' : 'budgetInput'), actual: sizeValue(details.requestBytes), limit: sizeValue(details.requestLimitBytes)
      }) : null
      const domesticResponseNote = (details) => {
        const reasons = { valid: 'parseValid', 'plain-text-fallback': 'parsePlainText', 'empty-result': 'parseEmpty', 'empty-content': 'parseEmpty', 'possibly-truncated-json': 'parseIncomplete', 'invalid-json': 'parseSyntax', 'ambiguous-json': 'parseAmbiguous', 'invalid-envelope': 'parseEnvelope', 'invalid-text-field': 'parseText', 'invalid-tool-calls-field': 'parseCalls', 'unknown-tool': 'parseUnknownTool', 'invalid-tool-arguments': 'parseArguments', 'invalid-tool-arguments-json': 'parseArguments' }
        return translate(t, 'responseDetail', {
          reason: reasons[details.reason] ? t(reasons[details.reason]) : details.reason,
          type: details.inputType, bytes: details.bytes ?? t('unknown'),
          normalized: details.normalizations?.length ? details.normalizations.join(', ') : t('noNormalization')
        })
      }
      const intlResponseNote = (details) => {
        const reasons = { valid: 'parseValid', 'plain-text-fallback': 'parsePlainText', 'empty-result': 'parseEmpty', 'empty-content': 'parseEmpty', 'possibly-truncated-json': 'parseIncomplete', 'native-structured-output-missing': 'parseOutputMissing', 'native-final-results': 'parseFinalCount', 'invalid-json': 'parseSyntax', 'ambiguous-json': 'parseAmbiguous', 'invalid-envelope': 'parseEnvelope', 'native-envelope': 'parseEnvelope', 'native-tool-envelope': 'parseCalls', 'invalid-text-field': 'parseText', 'invalid-tool-calls-field': 'parseCalls', 'unknown-tool': 'parseUnknownTool', 'invalid-tool-arguments': 'parseArguments', 'invalid-tool-arguments-json': 'parseArguments', 'native-result': 'parseNativeResult', 'cli-notice': 'parseNotice', 'cli-output-invalid': 'parseOutputInvalid', deadline: 'parseDeadline', 'error-frame': 'parseStreamError', 'permission-frame': 'parsePermissionFrame', 'result-before-init': 'parseResultBeforeInit', 'post-result-sequence': 'parsePostResult' }
        const valueTypes = { missing: 'factMissing', null: 'factNull', object: 'factObject', array: 'factArray', string: 'factString', number: 'factNumber', boolean: 'factBoolean', undefined: 'factUndefined' }
        const subtypeTypes = { missing: 'subtypeMissing', success: 'subtypeSuccess', error: 'subtypeError', other: 'subtypeOther' }
        const noticeClasses = { none: 'noticeNone', unclassified: 'noticeUnknown', 'tool-protocol': 'noticeUnknown', 'context-limit': 'noticeContext', 'insufficient-balance': 'noticeBalance', authentication: 'noticeAuth', 'access-denied': 'noticeAccess', 'rate-limit': 'noticeRate', 'local-permission': 'noticeLocalPermission', network: 'noticeNetwork' }
        const noticeSources = { none: 'noticeNone', stderr: 'noticeSourceStderr', stdout: 'noticeSourceStdout', 'assistant-text': 'noticeSourceAssistant', 'error-frame': 'noticeSourceError', 'result-frame': 'noticeSourceResult', mixed: 'noticeSourceMixed' }
        const facts = details.hasStructuredOutput === undefined ? '' : translate(t, 'structuredFacts', {
          present: t(details.hasStructuredOutput ? 'factReported' : 'factMissing'),
          type: t(valueTypes[details.structuredOutputType] ?? 'unknown'),
          resultType: t(details.resultTypeValid ? 'factYes' : 'factNo'),
          subtype: t(subtypeTypes[details.finalSubtypeClass] ?? 'unknown')
        })
        const notice = details.noticeClass && details.noticeClass !== 'none' ? translate(t, 'noticeDetail', {
          classification: t(noticeClasses[details.noticeClass] ?? 'noticeUnknown'),
          source: t(noticeSources[details.noticeSource] ?? 'unknown')
        }) : ''
        return translate(t, 'responseDetail', {
          mode: details.outputMode === 'native-json-schema' ? t('nativeOutput') : t('unknown'),
          reason: reasons[details.reason] ? t(reasons[details.reason]) : (details.reason || t('unknown')),
          finals: details.finalResultCount ?? t('unknown'),
          type: details.inputType || t('unknown'), bytes: details.bytes ?? t('unknown'),
          normalized: details.normalizations?.length ? details.normalizations.join(', ') : t('noNormalization'), facts, notice
        })
      }
      const intlProcessNote = (details) => {
        if (!details?.streamReason) return null
        const reasons = { none: 'streamReasonNone', 'json-parse': 'streamReasonJson', 'frame-shape': 'streamReasonShape', 'duplicate-init': 'streamReasonDuplicateInit', 'post-result-sequence': 'streamReasonPostResult', 'result-before-init': 'streamReasonResultBeforeInit', 'multiple-results': 'streamReasonMultiple', 'error-frame': 'streamReasonError', 'permission-frame': 'streamReasonPermission', 'missing-init': 'streamReasonMissingInit', 'missing-result': 'streamReasonMissingResult', 'nonzero-exit': 'streamReasonExit', deadline: 'streamReasonDeadline', 'first-byte-timeout': 'streamReasonFirstByte', cancelled: 'streamReasonCancelled', 'output-too-large': 'streamReasonTooLarge', 'spawn-error': 'streamReasonSpawn' }
        const phases = { 'await-init': 'streamPhaseAwait', 'after-init': 'streamPhaseInit', 'after-result': 'streamPhaseResult', draining: 'streamPhaseDrain', closed: 'streamPhaseClosed' }
        const stages = { none: 'parseStageNone', line: 'parseStageLine', tail: 'parseStageTail' }
        const frames = { none: 'frameNone', 'system-init': 'frameInit', system: 'frameSystem', assistant: 'frameAssistant', result: 'frameResult', error: 'frameError', 'control-request': 'frameControl', other: 'frameOther', malformed: 'frameMalformed' }
        const terminators = { none: 'terminatorNone', 'adapter-error': 'terminatorAdapter', 'adapter-drain': 'terminatorDrain', deadline: 'terminatorDeadline', 'external-cancel': 'terminatorCancel', 'child-error': 'terminatorChildError', 'natural-close': 'terminatorClose', 'spawn-error': 'terminatorSpawn' }
        return translate(t, 'streamDetail', {
          reason: t(reasons[details.streamReason] ?? 'unknown'), phase: t(phases[details.streamPhase] ?? 'unknown'),
          stage: t(stages[details.parseStage] ?? 'unknown'), index: details.frameIndex ?? 0, count: details.frameCount ?? 0,
          bytes: details.frameBytes ?? 0, inits: details.initCount ?? 0, results: details.resultCount ?? 0,
          frame: t(frames[details.lastFrameClass] ?? 'unknown'), terminator: t(terminators[details.terminationInitiator] ?? 'unknown'),
          closed: t(details.closeObserved ? 'factYes' : 'factNo'), deadline: t(details.deadlineReached ? 'factYes' : 'factNo')
        })
      }
      const responseNote = details => props.region === 'intl' ? intlResponseNote(details) : domesticResponseNote(details)
      const regionProcessNote = details => props.region === 'intl' ? intlProcessNote(details) : streamNote(details)
      const cliState = status?.cliCheck?.state === 'available'
        ? translate(t, 'cliAvailable', { version: status.cliCheck.version })
        : status?.cliCheck?.state === 'unavailable' ? translate(t, 'cliUnavailable', { code: status.cliCheck.code }) : t('notChecked')
      const setupState = status?.setup?.state
      const cellStyle = { padding: '7px 8px', borderBottom: `1px solid ${T_LINE}`, textAlign: 'left', verticalAlign: 'top' }
      const thCellStyle = { ...cellStyle, fontSize: 12, fontWeight: 500, color: T_MUTED }
      // The strip names the account the same way its card does: the name the CLI
      // recorded, and only the placeholder while nothing is signed in.
      const activeAccount = status?.accounts?.accounts?.find((account) => account.selected) ?? null
      const activeAccountLabel = activeAccount ? (activeAccount.identity?.nickname || activeAccount.label) : (props.region === 'intl' ? '—' : t('accountLegacy'))

      // CSV export of the bounded recent-call ring, generated in the page.
      // No server endpoint is added and nothing is uploaded.
      const exportCallsCsv = () => {
        try {
          const header = ['at', 'model', 'state', 'durationMs', 'inputTokens', 'outputTokens', 'toolCalls', 'errorCode']
          const rows = (usageQuery?.recentCalls ?? status?.usage?.recentCalls ?? []).map((call) => [
            new Date(call.at ?? Date.now()).toISOString(), call.model ?? '', call.state ?? '',
            call.durationMs ?? '', call.inputTokens ?? 0, call.outputTokens ?? 0, call.toolCalls ?? 0, call.errorCode ?? ''
          ])
          const safeCsvCell = (cell) => {
            const raw = String(cell ?? '')
            return /^[=+\-@\t\r]/u.test(raw) ? `'${raw}` : raw
          }
          const quoted = (cell) => '"' + safeCsvCell(cell).replaceAll('"', '""') + '"'
          const csv = [header, ...rows].map((row) => row.map(quoted).join(',')).join('\n')
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = 'codebuddy-calls-' + new Date().toISOString().slice(0, 10) + '.csv'
          document.body.appendChild(link)
          link.click()
          link.remove()
          scheduleTimer(() => URL.revokeObjectURL(url), 5000)
        } catch { showError(t('actionFailed')) }
      }
      // Showing only the tail of the executable path keeps it recognisable in the
      // card without dumping a full Windows path.
      const cliExecutablePath = status?.cliCheck?.path ? (String(status.cliCheck.path).length > 38 ? '…' + String(status.cliCheck.path).slice(-36) : String(status.cliCheck.path)) : t('sizeUnknown')

      return h('div', { className: 'cb-ui', style: { height: '100%', boxSizing: 'border-box', overflowY: 'auto', padding: 'var(--dsh-frame-top-clearance, 20px) clamp(16px, 3vw, 40px) 32px', color: 'var(--dsw-alias-label-primary, inherit)' } },
        h('div', { style: { display: 'grid', gap: 18, maxWidth: 1120, margin: '0 auto', minWidth: 0 } },
        h('header', { style: { display: 'grid', gap: 8 } },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' } },
            h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 } },
              h('div', { style: { width: 32, height: 32, borderRadius: 6, flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 700, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', letterSpacing: '.02em', color: T_TEXT, background: T_SUBTLE, border: `1px solid ${T_LINE_STRONG}` } }, 'CB'),
              h('div', { style: { display: 'grid', gap: 2, minWidth: 0 } },
                h('div', { style: { ...rowStyle, gap: 7 } },
                  h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-.02em' } }, t('sidebarEntry')), h(Hint, { label: t('hintShow') }, t('intro'))),
                h('p', { style: { margin: 0, fontSize: 12, color: T_MUTED, lineHeight: 1.45 } }, t('subtitle')))),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              props.regionSwitcher ?? null,
              status?.activeCalls > 0 ? h(Chip, { tone: 'ok' }, translate(t, 'active', { count: status.activeCalls })) : null,
              status?.pluginVersion ? h('code', { style: { fontSize: 11.5, color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, `v${status.pluginVersion}`) : null,
              status?.timeoutMs ? h('span', { style: { fontSize: 12, color: T_MUTED, whiteSpace: 'nowrap' } }, translate(t, 'timeoutChip', { seconds: status.timeoutMs / 1000 })) : null))),
        h('nav', {
          role: 'tablist',
          'aria-label': t('pageSections'),
          onKeyDown: (e) => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
            const idx = groups.indexOf(activeSection)
            if (idx < 0) return
            const next = groups[(idx + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length]
            setActiveSection(next)
          },
          style: { display: 'flex', gap: 2, margin: '2px 0 0', borderBottom: `1px solid ${T_LINE}`, overflowX: 'auto' }
        },
          ...groups.map(group => {
            const tabDot = group === 'connection' ? (status?.cliCheck?.state === 'available' ? T_OK : 'rgba(127,127,127,.45)')
              : group === 'accounts' && status?.accountError ? T_DANGER
              : group === 'logs' && (status?.logs?.failures ?? 0) > 0 ? T_WARN : null
            const tabBadge = group === 'models' ? `${enabledCount} / ${models.length}`
              : group === 'usage' && status?.usage?.calls ? String(status.usage.calls) : null
            return h('button', { key: group, type: 'button', role: 'tab', 'aria-selected': activeSection === group, 'aria-pressed': activeSection === group, onClick: () => setActiveSection(group), style: { border: 0, background: 'transparent', padding: '10px 14px', font: 'inherit', fontSize: 13.5, color: activeSection === group ? T_BRAND : T_MUTED, cursor: 'pointer', borderBottom: `2px solid ${activeSection === group ? T_BRAND : 'transparent'}`, marginBottom: -1, whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6, fontWeight: activeSection === group ? 600 : 400 } },
              h(Icon, { kind: group, size: 15 }),
              t('nav' + group),
              tabDot ? h('span', { style: { width: 6, height: 6, borderRadius: '50%', flex: '0 0 auto', background: tabDot } }) : null,
              tabBadge ? h('span', { style: { fontSize: 11, padding: '0 6px', borderRadius: 999, background: T_SOFT, color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, tabBadge) : null)
          })),
        h(SettingsSection, { active: activeSection, group: 'connection', style: sectionStyle(), 'aria-label': t('quickSetup') },
          h(SectionHeading, { kind: 'connection', hint: h(Hint, { label: t('hintShow') }, [t('setupNote'), t('cliCheckNote')].join(' ')), actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h(Chip, { tone: status?.cliCheck?.state === 'available' ? 'ok' : 'plain' }, setupState === 'installing' ? t('installing') : setupState === 'detecting' ? t('detecting') : cliState),
            h('button', { type: 'button', disabled: netProbeBusy || !!action || snapshot?.status !== 'ready', onClick: probeNetwork, style: buttonStyle }, t(netProbeBusy ? 'probeNetworkBusy' : 'probeNetworkBtn')),
            h('button', { type: 'button', disabled: checking || !!action || dirty || snapshot?.status !== 'ready', onClick: checkCli, style: buttonStyle }, checking ? t('inspectBusy') : t('inspect')),
            h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: setup, style: primaryButtonStyle }, action === 'setup' ? t('setupBusy') : t('setup'))) }, t('quickSetup')),
          h('div', { className: 'cb-metric-strip' },
            h('div', { className: 'cb-metric-item' },
              h('div', { style: { fontSize: 11.5, color: T_MUTED } }, t('cliExecutable')),
              h('code', { title: cliExecutablePath, style: { fontSize: 12.5, display: 'block', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, cliExecutablePath)),
            h('div', { className: 'cb-metric-item' },
              h('div', { style: { fontSize: 11.5, color: T_MUTED } }, t('cliVersionLabel')),
              h('code', { style: { fontSize: 12.5, display: 'block', marginTop: 2 } }, status?.cliCheck?.version || t('sizeUnknown'))),
            h('div', { className: 'cb-metric-item' },
              h('div', { style: { fontSize: 11.5, color: T_MUTED } }, t('lastCheckedLabel')),
              h('code', { style: { fontSize: 12.5, display: 'block', marginTop: 2 } }, status?.cliCheck?.checkedAt ? formatTime(status.cliCheck.checkedAt) : t('sizeUnknown')))),
          netProbe ? h('div', { role: 'status', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '8px 12px', borderRadius: 6, fontSize: 12.5, border: `1px solid ${netProbe.ok ? 'rgba(22,163,74,.30)' : 'rgba(220,38,38,.32)'}`, background: netProbe.ok ? 'rgba(22,163,74,.06)' : 'rgba(220,38,38,.06)', color: T_TEXT } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: netProbe.ok ? T_OK : T_DANGER, flex: '0 0 auto' } }),
              h('strong', null, netProbe.ok
                ? translate(t, 'probeReachable', { ms: netProbe.elapsedMs ?? 0, status: netProbe.status || '-' })
                : translate(t, netProbe.code === 'PROBE_TIMEOUT' ? 'probeTimeout' : 'probeUnreachable', { ms: netProbe.elapsedMs ?? 0 })),
              !netProbe.ok && netProbe.message ? h('span', { style: { color: T_MUTED } }, netProbe.message) : null),
            netProbe.target ? h('code', { style: { fontSize: 11.5, color: T_MUTED } }, netProbe.target.replace(/^https?:\/\//u, '') + (netProbe.viaProxy ? ` via ${netProbe.viaProxy}` : '')) : null) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: T_MUTED } },
            h('span', null, translate(t, 'networkFacts', { proxy: status?.proxyUrl || status?.network?.proxy || t('unknown'), ca: status?.network?.caFile || t('unknown'), node: status?.network?.nodeMajor ?? '?' })),
            h(Hint, { label: t('hintShow') }, t('networkHint'))),
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12, color: T_MUTED } },
            h('span', null, t('cliCheckNote')),
            h(SafeExternalLink, { href: props.region === 'intl' ? 'https://www.codebuddy.ai/docs/cli/installation' : 'https://www.codebuddy.cn/docs/cli/installation', style: { color: T_BRAND, textDecoration: 'none', whiteSpace: 'nowrap' } }, `${t('installationGuide')} ↗`)),
          props.region !== 'intl' ? h('details', { open: catalog?.errorCode === 'CLI_LOGIN_REQUIRED' || lastCall?.errorCode === 'CLI_AUTH_REQUIRED' || undefined, style: { border: `1px solid ${T_LINE}`, borderRadius: 6, padding: '9px 12px', background: T_SUBTLE } },
            h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8, listStyle: 'none', color: T_TEXT } },
              t('loginTitle'),
              h('span', { className: 'cb-caret', style: { marginLeft: 'auto', fontSize: 11, color: T_MUTED } }, '▶')),
            h('div', { style: { display: 'grid', gap: 10, marginTop: 12 } },
              h(Notice, null, status?.loginCommand ? t('loginHelp') : t('loginMissing')),
              status?.loginCommand ? h(React.Fragment, null,
                h('code', { style: { ...inputStyle(), display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, status.loginCommand),
                h('button', { type: 'button', onClick: copyLogin, style: { ...buttonStyle, justifySelf: 'start' } }, t('copyLogin'))) : null)) : null),
        status?.accounts ? h(SettingsSection, { active: activeSection, group: 'accounts', style: sectionStyle(), 'aria-label': t('accountsTitle') },
          // Both page-level actions live in the card header, on the title line, so
          // they sit where the user looks for them instead of on a stray row.
          h(SectionHeading, { kind: 'accounts', hint: h(Hint, { label: t('hintShow') }, [t('accountValidation'), t('accountPrivacy')].join(' ')) }, t('accountsTitle')),
          h('p', { style: { margin: '-4px 0 0', fontSize: 12.5, color: T_MUTED, lineHeight: 1.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
            h('span', null, t('accountNote')),
            status.cliRuntime === 'native' ? h(Hint, { label: t('hintShow') }, t('accountNativeNotice')) : null),
          status.accounts.storageError ? h('p', { role: 'alert' }, t('accountStoreError')) : null,
          status?.accountError ? h('div', { role: 'alert', style: { padding: '9px 12px', borderRadius: 6, border: '1px solid rgba(220,38,38,.32)', background: 'rgba(220,38,38,.06)', fontSize: 12.5, color: T_TEXT, display: 'grid', gap: 4 } },
            h('strong', null, translate(t, 'accountErrorTitle', { code: status.accountError })),
            guidance(status.accountError) ? h('span', { style: { color: T_MUTED } }, guidance(status.accountError)) : null) : null,
          !status.accounts.supported ? h(Notice, null, t('accountUnsupported')) : h(React.Fragment, null,

            // 顶部 4 项概览统一收敛为 1px 竖线分隔的紧凑指标跳转带，避免散落药丸按钮。
            h('div', { className: 'cb-metric-strip' },
              ...summaryCells.map(([target, label, value, tone], index) => h('button', { key: label + index, type: 'button', className: 'cb-metric-item', onClick: () => {
                const regionSuffix = props.region ?? 'cn'
                const targetId = `${target}-${regionSuffix}`
                const go = () => {
                  const scope = document.querySelector(`[data-region="${regionSuffix}"]`)
                  const node = scope?.querySelector(`#${targetId}`) || document.getElementById(targetId) || scope?.querySelector(`#${target}`) || document.getElementById(target)
                  if (node) node.scrollIntoView({ block: 'nearest' })
                }
                // The rotation switch moved to the connection page, so this cell
                // switches page first and only then scrolls to it.
                if (target === 'cb-rewrite') { setActiveSection('connection'); scheduleTimer(go, 60) } else go()
              } },
                h('span', { style: { fontSize: 11.5, color: T_MUTED } }, t(label)),
                h('strong', { style: { fontSize: 13.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tone ? T_TEXT : T_MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, value)))),
            h('div', { id: `cb-account-current-${props.region ?? 'cn'}`, style: ACCT.card },
              h('div', { style: ACCT.head },
                // One module for everything: the current account's card and the list of
                // the others used to be two blocks, which read as two features.
                h(Icon, { kind: 'accounts', size: 15 }),
                h('strong', { style: ACCT.title }, t('accountOverviewTitle')),
                noDefaultHere ? null : currentAccount && currentAccount.exhaustedUntil
                  ? h(Chip, { tone: 'plain' }, translate(t, 'accountExhausted', { time: formatTime(currentAccount.exhaustedUntil) }))
                  : h(Chip, { tone: 'brand' }, t('accountSelected')),
                noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountDefaultAccount')),
                noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountReadOnly')),
                h('span', { style: { flex: 1, minWidth: 8 } }),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('button', { type: 'button', disabled: !!action || !!maintBusy || Object.values(quotaBusy).some(Boolean) || dirty || readOnly || !!status.accounts.storageError, style: primaryButtonStyle, onClick: refreshAll, title: t('quotaRefreshAllNote') }, Object.values(quotaBusy).some(Boolean) ? t('refreshing') : t('quotaRefresh')),
                  h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!status.accounts.storageError, style: buttonStyle, onClick: () => runMaintenance('checkin', { all: true }) }, maintBusy === 'checkin' ? t('checkinBusy') : t('checkinAll')),
                  h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!status.accounts.storageError, style: buttonStyle, onClick: () => runMaintenance('keepalive', { all: true }) }, maintBusy === 'keepalive' ? t('keepaliveBusy') : t('keepaliveAll')),
                  status.cliRuntime === 'native' ? h('button', { type: 'button', style: buttonStyle, onClick: revealCliPath }, t('accountPickProgram')) : null)),
              noDefaultHere
                ? h('div', { style: { ...ACCT.body, gridTemplateColumns: '1fr' } },
                  h('span', { style: { fontSize: 12.5, color: T_MUTED, lineHeight: 1.5 } }, t('accountDefaultEmpty')))
                : h(React.Fragment, null,
                  h('div', { style: { ...ACCT.body, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, alignItems: 'start', boxShadow: `inset 2px 0 0 ${T_BRAND}` } },
                    h('div', { style: { display: 'grid', gap: 10, minWidth: 0 } },
                      currentIdentity?.present && currentIdentityCode === ''
                        ? h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
                          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                            h('strong', { style: { fontSize: 16, fontWeight: 700, color: T_TEXT, lineHeight: 1.3 } }, currentIdentity.nickname || currentLabel),
                            h(Chip, { tone: 'ok' }, t('accountStatusSignedIn')),
                            currentAccount && renamingId === currentAccount.id
                              ? h(InlineRename, {
                                compact: true,
                                value: renameDraft,
                                onChange: setRenameDraft,
                                onSave: async () => { if (!renameDraft.trim() || action || readOnly) return; await accountAction('rename', currentAccount.id, { label: renameDraft.trim() }); if (!mountedRef.current) return; setRenamingId(''); setRenameDraft('') },
                                onCancel: () => { setRenamingId(''); setRenameDraft('') },
                                placeholder: currentAccount.label,
                                ariaLabel: t('accountLabel'),
                                saveLabel: t('renameSaveBtn'),
                                cancelLabel: t('renameCancelBtn'),
                                disabled: !!action || readOnly
                              })
                              : currentAccount
                                ? h('button', { type: 'button', style: { ...buttonStyle, padding: '2px 8px', fontSize: 11.5 }, disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(currentAccount.id); setRenameDraft(currentAccount.label || '') } }, t('renameBtn'))
                                : null),
                          h('span', { style: { fontSize: 12, color: T_MUTED, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } },
                            `${currentIdentity.uid ? currentIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${currentIdentity.expiresAt ? formatTime(currentIdentity.expiresAt) : t('sizeUnknown')}`))
                        : identityLine(currentIdentity, currentIdentityCode),
                      maintBadgeLine(currentKey),
                      balances[currentKey]?.available ? creditPackages(currentKey, 'start') : null,
                      !currentSignedIn && currentAccount?.loginCommand ? h('div', { style: { display: 'grid', gap: 8, marginTop: 2 } },
                        h('code', { style: { overflowWrap: 'anywhere', fontSize: 12 } }, currentAccount.loginCommand),
                        h('button', { type: 'button', style: { ...buttonStyle, justifySelf: 'start' }, onClick: () => copyLoginCommand(currentAccount.loginCommand) }, t('copyLogin'))) : null),
                    h('div', { style: { display: 'grid', gap: 6, justifyItems: 'stretch', minWidth: 0 } },
                      creditPanel(currentKey, { showPackages: false }),
                      quotaNoteLine(currentKey))),
                  h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderTop: `1px solid ${T_LINE}`, fontSize: 12, color: T_MUTED } },
                    usageLine(currentAccount || { usage: status?.usage }),
                    currentAccount ? lastUsedLine(currentAccount) : null)),
              // The other accounts live inside the same card, right under the current one.
              otherRows.length ? h('div', { id: `cb-account-list-${props.region ?? 'cn'}` }, otherRows) : null),
            h('div', { id: `cb-account-add-${props.region ?? 'cn'}`, style: ACCT.card },
              h('div', { style: ACCT.head },
                h('strong', { style: ACCT.title }, t('accountAddTitle')),
                h('span', { style: { flex: 1, minWidth: 8 } }),
                addStep ? null : h('button', { type: 'button', style: primaryButtonStyle, disabled: !!action || dirty || readOnly || !!status.accounts.storageError, onClick: addAccount }, t('accountAdd'))),
              addStep ? h('div', { style: { ...ACCT.body, gap: 8 } },
                h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginStart')),
                addCommand ? h('code', { style: { overflowWrap: 'anywhere', fontSize: 12 } }, addCommand) : h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginGenerating')),
                h('div', { style: { ...rowStyle, padding: 0, gap: 8 } },
                  addCommand ? h('button', { type: 'button', style: buttonStyle, onClick: () => copyLoginCommand(addCommand) }, t('copyLogin')) : null,
                  h('button', { type: 'button', style: primaryButtonStyle, disabled: !!action || readOnly || !pendingAdd || !addCommand, onClick: confirmAccountLogin }, t('accountLoginDone')),
                  h('button', { type: 'button', style: buttonStyle, disabled: !!action || readOnly, onClick: cancelAdd }, t('accountLoginCancel')))) : null),
            h('details', { style: { border: `1px solid ${T_LINE}`, borderRadius: 8, padding: '10px 14px', background: T_SUBTLE } },
              h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', listStyle: 'none', color: T_TEXT } },
                t('accountGuide'),
                h(Hint, { label: t('hintShow') }, [t('accountGuideSteps'), t('accountGuideErrors')].join(' ')),
                h('span', { className: 'cb-caret', style: { marginLeft: 'auto', fontSize: 11, color: T_MUTED } }, '▶')),
              h('div', { style: { marginTop: 10, display: 'grid', gap: 8 } },
                /^https:\/\//iu.test(t('accountGuideUrl')) ? h(SafeExternalLink, { href: t('accountGuideUrl'), style: { color: T_BRAND, textDecoration: 'none', fontSize: 12.5, justifySelf: 'start' } }, `${t('accountGuideLink')} ↗`) : null)))) : null,
        h(SettingsSection, { id: `cb-rewrite-${props.region ?? 'cn'}`, active: activeSection, group: 'connection', style: sectionStyle(), 'aria-label': t('rewriteTitle') },
          h(SectionHeading, { kind: 'connection', actions: h(Chip, { tone: 'plain' }, t('autoSavedChip')) }, t('rewriteTitle')),
          h('div', { className: 'cb-stack-rows', style: { display: 'grid' } },
          h(SwitchRow, { title: t('rewriteClientNames'), subtitle: t('rewriteClientNamesToggle'), hint: h(Hint, { label: t('hintShow') }, t('rewriteClientNamesNote')), checked: draft.rewriteClientNames !== false, disabled: busy || rewriteBusy || !!action || dirty || readOnly, onChange: saveRewrite }),
          rewriteBusy ? h(Notice, null, t('saving')) : null,
          status?.usage?.lastCall?.diagnostics?.rewrite
            ? h('div', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45, marginTop: -4 } }, translate(t, 'rewriteAudit', { hits: status.usage.lastCall.diagnostics.rewrite.hits ?? 0, residual: status.usage.lastCall.diagnostics.rewrite.residual ?? 0 }))
            : null,
          // Opt-in capture of a redacted request sample. Same reasoning as the
          // identity switch: it commits on its own, so it never depends on the
          // advanced connection form being expanded or its Save being pressed.
          h(SwitchRow, { title: t('captureRequestSamples'), subtitle: t('captureRequestSamplesToggle'), hint: h(Hint, { label: t('hintShow') }, t('captureRequestSamplesNote')), checked: draft.captureRequestSamples === true, disabled: busy || captureBusy || !!action || dirty || readOnly, onChange: saveCapture }),
          captureBusy ? h(Notice, null, t('saving')) : null,
          h(SwitchRow, { title: t('imageBase64'), subtitle: t('imageBase64Toggle'), hint: h(Hint, { label: t('hintShow') }, t('imageBase64Note')), checked: draft.imageBase64 !== false, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('imageBase64', next) }),
          prefBusy ? h(Notice, null, t('saving')) : null,
          // Failing over to another account when one runs out of credits. It commits
          // the moment it moves, like the switches above it.
          h(SwitchRow, { title: t('accountRotation'), subtitle: t('accountRotationToggle'), hint: h(Hint, { label: t('hintShow') }, t('accountRotationNote')), checked: rotationOn, disabled: !!action || dirty || readOnly || !!status?.accounts?.storageError, onChange: (next) => accountAction('rotation', null, { mode: next ? 'quota' : 'off' }) }),
          h(SwitchRow, { title: t('autoCheckin'), subtitle: t('autoCheckinToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoCheckinNote')), checked: draft.autoCheckin === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoCheckin', next) }),
          h(SwitchRow, { title: t('autoTokenKeepalive'), subtitle: t('autoTokenKeepaliveToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoTokenKeepaliveNote')), checked: draft.autoTokenKeepalive === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoTokenKeepalive', next) }),
          h(SwitchRow, { title: t('allowCliCredentialRefresh'), subtitle: t('allowCliCredentialRefreshToggle'), hint: h(Hint, { label: t('hintShow') }, t('allowCliCredentialRefreshNote')), checked: draft.allowCliCredentialRefresh === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('allowCliCredentialRefresh', next) }),
          h(SwitchRow, { title: t('textStreamTitle'), subtitle: t('textStreamToggle'), checked: draft.textStreamMode === true, disabled: busy || prefBusy || !!action || dirty || readOnly, switchLabel: t('textStreamLabel'), onChange: (next) => savePref('textStreamMode', next) }))),
        // Low-frequency connection parameters come last and stay collapsed, so the
        // two request-behaviour switches above remain first-screen content.
        h(SettingsDetails, { active: activeSection, group: 'connection', 'data-cli-advanced': '1', style: { ...sectionStyle(), display: 'block' }, 'aria-label': t('settings') },
          h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: T_TEXT, listStyle: 'none' } },
            h(Icon, { kind: 'connection', size: 15 }),
            t('settings'),
            h(Hint, { label: t('hintShow') }, [t('modelNote'), t('timeoutHelp')].join(' ')),
            h('span', { className: 'cb-caret', style: { marginLeft: 'auto', fontSize: 11, color: T_MUTED } }, '▶')),
          h('div', { className: 'cb-stack-rows', style: { display: 'grid', gap: 4, marginTop: 12 } },
          textInput('cliPath', 'text', { 'data-cli-path': '1' }), textInput('configDir'),
          // Model selector backed by the synced catalog; preserves any unlisted/custom id
          // already saved and auto-resets effort if the newly selected model doesn't support it.
          label('model', h('select', {
            value: draft.model ?? '',
            disabled: busy || !!action || readOnly,
            onChange: (event) => {
              const nextModelId = event.target.value
              const targetModel = models.find((item) => item.id === (nextModelId || catalog?.currentModelId))
              const nextEfforts = targetModel?.efforts ?? []
              setDraft((old) => {
                const keepEffort = !old.effort || nextEfforts.some((item) => item.id === old.effort)
                return { ...old, model: nextModelId, effort: keepEffort ? old.effort : '' }
              })
              setDirty(true)
              clearNotice()
            },
            style: { ...inputStyle(), background: 'var(--dsw-alias-background-primary, Canvas)' }
          },
            h('option', { value: '' }, catalog?.currentModelId ? `${t('followDefault')} (${catalog.currentModelId})` : t('followDefault')),
            ...models.filter((item) => !hiddenModels.has(item.id)).map((item) => h('option', { key: item.id, value: item.id }, `${item.name} (${item.id})${typeof item.multiplier === 'number' ? ` · ×${item.multiplier}` : ''}`)),
            draft.model && !models.some((item) => !hiddenModels.has(item.id) && item.id === draft.model) ? h('option', { value: draft.model }, draft.model) : null)),
          label('effort', h('select', { value: draft.effort ?? '', disabled: busy || !!action || readOnly, onChange: (event) => edit('effort', event.target.value), style: { ...inputStyle(), background: 'var(--dsw-alias-background-primary, Canvas)' } },
            h('option', { value: '' }, t('followDefault')),
            ...efforts.map((item) => h('option', { key: item.id, value: item.id }, item.name)),
            draft.effort && !efforts.some((item) => item.id === draft.effort) ? h('option', { value: draft.effort }, draft.effort) : null)),
          textInput('timeoutMs', 'number', { min: 15000, max: 600000, step: 1000 }),
          label('firstByteTimeoutField', h('input', {
            type: 'number', min: 0, max: 600000, step: 1000,
            value: draft.firstByteTimeoutMs ?? 0,
            disabled: busy || !!action || readOnly,
            onChange: (event) => edit('firstByteTimeoutMs', event.target.value),
            style: inputStyle()
          }), t('firstByteTimeoutHint')),
          // 0 keeps the previous unbounded behaviour, so an untouched form field
          // never starts queueing requests behind an accidental default.
          // The bound matches what both providers clamp to (0-32); offering a higher
          // number here would look accepted and then be silently lowered.
          label('maxConcurrency', h('input', {
            type: 'number', min: 0, max: 32, step: 1,
            value: draft.maxConcurrency ?? 0,
            disabled: busy || !!action || readOnly,
            onChange: (event) => edit('maxConcurrency', event.target.value),
            style: inputStyle()
          }), t('maxConcurrencyHint')),
          label('proxyUrlField', h('input', {
            type: 'text',
            value: draft.proxyUrl ?? '',
            placeholder: 'http://127.0.0.1:7897',
            disabled: busy || !!action || readOnly,
            onChange: (event) => edit('proxyUrl', event.target.value),
            style: inputStyle()
          }), t('proxyUrlHint')),
          h('div', { style: { ...rowStyle, paddingTop: 6 } }, h('button', { type: 'button', disabled: busy || !!action || !dirty || readOnly, onClick: save, style: primaryButtonStyle }, busy ? t('saving') : t('save'))),
          dirty ? h(Notice, null, t('saveFirst')) : null)),
        h(SettingsSection, { active: activeSection, group: 'models', style: sectionStyle(), 'aria-label': t('models') },
          h(SectionHeading, { kind: 'models', actions: h('div', { style: { ...rowStyle, gap: 8, flexWrap: 'nowrap', padding: 0 } },
            h(Chip, { tone: enabledCount ? 'ok' : 'plain' }, translate(t, 'modelsEnabledChip', { total: models.length, enabled: enabledCount })),
            Number.isFinite(catalog?.fetchedAt) ? h('span', { style: { fontSize: 12, color: T_MUTED, whiteSpace: 'nowrap' } }, translate(t, 'modelsUpdatedAt', { time: formatTime(catalog.fetchedAt) })) : null,
            h('button', { type: 'button', disabled: !!action || dirty || snapshot?.status !== 'ready', onClick: refreshModels, style: { ...buttonStyle, padding: '6px 10px' } }, action === 'refreshModels' || catalog?.state === 'checking' ? t('refreshing') : t('refreshModels'))) }, t('models')),
          !models.length ? h(Notice, null, catalog?.errorMessage || t('catalogEmpty')) : null,
          catalog?.state === 'stale' ? h(Notice, null, translate(t, 'catalogStale', { message: catalog.errorMessage })) : null,
          h('div', { style: { ...rowStyle, gap: 8, fontSize: 12, color: T_MUTED } }, h(Notice, null, t('imagesShort')),
            h(SafeExternalLink, { href: t('toolCoverageUrl') }, t('toolCoverage')), h(Hint, { label: t('hintShow') }, t('imagesHelp'))),
          models.length ? h(React.Fragment, null,
            // 工具栏拆为两排：第一排为状态分段与常驻批量操作，第二排为搜索框与能力筛选，避免 9 控件单行拥挤折行
            h('div', { style: { display: 'grid', gap: 8 } },
              h('div', { style: { ...rowStyle, gap: 8, padding: '6px 10px', borderRadius: 8, border: `1px solid ${selectedModels.length ? 'rgba(59,130,246,.35)' : T_LINE}`, background: selectedModels.length ? 'rgba(59,130,246,.08)' : 'rgba(127,127,127,.03)' } },
                h(Segmented, {
                  ariaLabel: t('modelState'),
                  value: modelStateFilter,
                  onChange: setModelStateFilter,
                  options: [
                    { value: 'all', label: translate(t, 'modelsTabAll', { count: models.length }) },
                    { value: 'enabled', label: `${t('modelEnabled')} ${enabledCount}` },
                    { value: 'disabled', label: `${t('modelDisabled')} ${models.length - enabledCount}` }
                  ]
                }),
                h('span', { style: { flex: 1, minWidth: 4 } }),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => toggleSelectedModels(false), style: selectedModels.length ? { ...buttonStyle, borderColor: T_BRAND, color: T_BRAND } : buttonStyle }, selectedModels.length ? `${t('disableSelected')} (${selectedModels.length})` : t('disableSelected')),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => toggleSelectedModels(true), style: selectedModels.length ? primaryButtonStyle : buttonStyle }, selectedModels.length ? `${t('enableSelected')} (${selectedModels.length})` : t('enableSelected')),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => setSelectedIds(new Set()), style: buttonStyle }, t('clearSelection')),
                lastBatch ? h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: undoBatch, style: buttonStyle }, t('undoBatch')) : null),
              h('div', { style: { ...rowStyle, gap: 8 } },
                h('input', { type: 'search', value: search, onChange: (event) => setSearch(event.target.value), placeholder: t('searchModels'), 'aria-label': t('searchModels'), style: { ...inputStyle(), flex: '1 1 200px', minWidth: 160 } }),
                h('div', { style: { display: 'inline-flex', alignItems: 'center', background: T_SUBTLE, border: `1px solid ${T_LINE}`, borderRadius: 6, padding: 2, gap: 2 } },
                  h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capImages, onClick: () => setCapImages(v => !v), style: { border: `1px solid ${capImages ? T_LINE_STRONG : 'transparent'}`, padding: '3px 9px', borderRadius: 4, font: 'inherit', fontSize: 12, cursor: 'pointer', background: capImages ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent', color: capImages ? T_TEXT : T_MUTED, fontWeight: capImages ? 600 : 400 } }, t('images')),
                  h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capReasoning, onClick: () => setCapReasoning(v => !v), style: { border: `1px solid ${capReasoning ? T_LINE_STRONG : 'transparent'}`, padding: '3px 9px', borderRadius: 4, font: 'inherit', fontSize: 12, cursor: 'pointer', background: capReasoning ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent', color: capReasoning ? T_TEXT : T_MUTED, fontWeight: capReasoning ? 600 : 400 } }, t('efforts')),
                  h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capLowMult, onClick: () => setCapLowMult(v => !v), style: { border: `1px solid ${capLowMult ? T_LINE_STRONG : 'transparent'}`, padding: '3px 9px', borderRadius: 4, font: 'inherit', fontSize: 12, cursor: 'pointer', background: capLowMult ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent', color: capLowMult ? T_TEXT : T_MUTED, fontWeight: capLowMult ? 600 : 400 } }, '≤1×')))),
            h('div', { style: { overflow: 'auto', maxHeight: 540, border: `1px solid ${T_LINE}`, borderRadius: 8 } }, h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 13 } },
              h('thead', { style: { position: 'sticky', top: 0, zIndex: 2, background: 'var(--dsw-alias-background-primary, Canvas)', boxShadow: `0 1px 0 ${T_LINE}` } }, h('tr', null,
                h('th', { scope: 'col', style: { ...thCellStyle, whiteSpace: 'nowrap', width: 32 } }, h('input', {
                  type: 'checkbox',
                  'aria-label': t('selectAll'),
                  checked: shown.length > 0 && shown.every((item) => selectedIds.has(item.id)),
                  disabled: !!action || dirty || readOnly || shown.length === 0,
                  onChange: (event) => { if (event.target.checked) selectShownModels(); else deselectShownModels() }
                })),
                ...['modelName', 'modelState', 'multiplier', 'efforts', 'context', 'images'].map((key) => {
                  const sortable = ['modelName', 'modelState', 'multiplier', 'context'].includes(key)
                  const active = sortKey === key
                  const cycle = () => {
                    if (!active) { setSortKey(key); setSortDir(1) }
                    else if (sortDir === 1) setSortDir(-1)
                    else { setSortKey(''); setSortDir(1) }
                  }
                  return h('th', { key, scope: 'col', 'aria-sort': active ? (sortDir === 1 ? 'ascending' : 'descending') : 'none', style: { ...thCellStyle, whiteSpace: 'nowrap' } },
                    sortable ? h('button', { type: 'button', onClick: cycle, title: t('sortHint'), style: { ...buttonStyle, padding: '2px 5px', border: 0, fontSize: 12, color: active ? T_TEXT : T_MUTED, fontWeight: active ? 600 : 500 } },
                      t(key), active ? (sortDir === 1 ? ' ↑' : ' ↓') : '') : t(key))
                }),
                h('th', { scope: 'col', style: { ...thCellStyle, whiteSpace: 'nowrap', width: 56, textAlign: 'right' } }, t('modelEnable')))),
              h('tbody', null, ...shown.map((item) => {
                const modelEnabled = !hiddenModels.has(item.id)
                return h('tr', { key: item.id, style: modelEnabled ? undefined : { opacity: .55 } },
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap' } }, h('input', {
                    type: 'checkbox', checked: selectedIds.has(item.id), disabled: !!action || dirty || readOnly,
                    'aria-label': `${t('selectColumn')} ${item.name}`,
                    onChange: (event) => toggleSelection(item.id, event.target.checked)
                  })),
                  h('td', { style: cellStyle }, h('div', { style: { fontWeight: 600 } }, item.name), h('code', { style: { opacity: .75, fontSize: 12, overflowWrap: 'anywhere' } }, item.id)),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap' } }, h(Chip, { tone: modelEnabled ? 'ok' : 'plain' }, t(modelEnabled ? 'modelEnabled' : 'modelDisabled'))),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap' } }, typeof item.multiplier === 'number'
                    ? (item.multiplier >= 2 ? h(Chip, { tone: 'warn' }, `×${item.multiplier}`) : `×${item.multiplier}`)
                    : item.credits || t('unknown')),
                  h('td', { style: cellStyle }, item.efforts?.map((option) => option.id).join(' / ') || t('noEffort')),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap' } }, item.contextWindow
                    ? h('div', { style: { display: 'grid', gap: 3, minWidth: 80 } },
                        h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, item.contextWindow.toLocaleString()),
                        h('div', { style: { height: 3, borderRadius: 999, background: T_SOFT, overflow: 'hidden' } },
                          h('div', { style: { width: `${Math.max(6, Math.round((item.contextWindow / maxCtxWindow) * 100))}%`, height: '100%', background: T_ACCENT, opacity: .72 } })))
                    : t('unknown')),
                  h('td', { style: cellStyle }, t(item.supportsImages === true ? 'imagesYes' : 'imagesNo')),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', textAlign: 'right' } }, h(Switch, { checked: modelEnabled, disabled: !!action || dirty || readOnly, label: `${t('modelEnable')} ${item.name}`, onChange: (next) => toggleModel(item.id, next) })))
              }),
              !shown.length ? h('tr', null, h('td', { colSpan: 8, style: { padding: 0 } }, h(EmptyState, {
                icon: 'models',
                title: t('noMatches'),
                actionLabel: (search || modelStateFilter !== 'all' || capImages || capReasoning || capLowMult) ? t('clearSelection') : '',
                onAction: () => { setSearch(''); setModelStateFilter('all'); setCapImages(false); setCapReasoning(false); setCapLowMult(false) }
              }))) : null)))) : null,
          h('div', { style: { ...rowStyle, justifyContent: 'space-between', alignItems: 'center', gap: 12 } },
            h('span', { style: { fontSize: 12.5, color: T_MUTED } }, translate(t, 'modelsSelectionStatus', { total: models.length, selected: selectedModels.length, hidden: hiddenModels.size })),
            h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: 'right' } }, t('creditsNote')))),
        h('div', { style: { display: activeSection === 'usage' ? 'grid' : 'none', gap: 16, minWidth: 0 }, 'aria-label': t('usage') },
          (() => {
            const u = status?.usage ?? {}
            const q = usageQuery
            const fmtNum = (n) => {
              const v = Number(n) || 0
              if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M'
              if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K'
              return String(v)
            }
            const { totals, inTok, cacheTok, outTok, hitRatio, perModel, maxModelTok, buckets, recent, maxBucketVal, failRows, maxFail, failTotal, modelOptions } = usageDerived
            const ringR = 16, ringC = 2 * Math.PI * ringR
            const bucketVal = (b) => usageChartMode === 'calls' ? (Number(b.calls) || 0) : usageChartMode === 'duration' ? (Number(b.avgDurationMs) || 0) : ((Number(b.inputTokens) || 0) + (Number(b.outputTokens) || 0))
            const rangeLabels = {
              today: t('usageRangeToday'),
              '24h': t('usageScope24h'),
              '7d': t('usageScope7d'),
              '30d': t('usageScope30d'),
              custom: `${usageFrom || '…'} ~ ${usageTo || '…'}`
            }
            const scopeNote = translate(t, 'usageScopeNote', {
              range: rangeLabels[usageRange] || usageRange,
              model: usageModel ? translate(t, 'usageScopeModel', { model: usageModel }) : t('usageScopeAllModels'),
              days: q?.retentionDays ?? 90
            })
            return h(React.Fragment, null,
              // Card 0: Filter bar (time range + scope hint + custom dates + model + refresh)
              h('section', { style: { ...sectionStyle(), gap: 10, padding: '14px 16px' } },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h(Segmented, {
                      ariaLabel: t('usageTimeRangeAria'),
                      value: usageRange,
                      onChange: setUsageRange,
                      options: [
                        { value: 'today', label: t('usageRangeToday') },
                        { value: '24h', label: t('usageRange24h') },
                        { value: '7d', label: t('usageRange7d') },
                        { value: '30d', label: t('usageRange30d') },
                        { value: 'custom', label: t('usageRangeCustom') }
                      ]
                    }),
                    h(Hint, { label: t('hintShow') }, scopeNote)),
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('select', {
                      'aria-label': t('usageFilterModelAria'),
                      value: usageModel,
                      onChange: (e) => setUsageModel(e.target.value),
                      style: { ...inputStyle(), width: 'auto', minWidth: 160, maxWidth: 260, padding: '5px 10px', fontSize: 12.5, background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT }
                    },
                      h('option', { value: '', style: { background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT } }, t('usageAllModels')),
                      ...modelOptions.map((m) => h('option', { key: m, value: m, style: { background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT } }, m))),
                    h('button', {
                      type: 'button',
                      disabled: usageLoading,
                      onClick: () => setUsageRefreshSeq((n) => n + 1),
                      style: { ...buttonStyle, padding: '5px 11px', fontSize: 12.5 }
                    }, usageLoading ? t('usageLoading') : t('usageRefresh')))),
                usageRange === 'custom' ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: T_MUTED } },
                  h('span', null, t('usageDateRange')),
                  h('input', { type: 'date', 'aria-label': t('usageStartDateAria'), value: usageFrom, max: usageTo || undefined, onChange: (e) => setUsageFrom(e.target.value), style: { ...inputStyle(), width: 'auto', padding: '4px 8px', fontSize: 12.5, background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT } }),
                  h('span', null, t('usageTo')),
                  h('input', { type: 'date', 'aria-label': t('usageEndDateAria'), value: usageTo, min: usageFrom || undefined, onChange: (e) => setUsageTo(e.target.value), style: { ...inputStyle(), width: 'auto', padding: '4px 8px', fontSize: 12.5, background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT } })) : null,
                usageError ? h('div', { role: 'alert', style: { fontSize: 12, color: T_DANGER } }, t('usageQueryFailed')) : null),
              // 顶部 5 项核心指标采用单行 1px 竖线紧凑指标条，打破 6 格等宽方框墙
              h('section', { style: { ...sectionStyle(), opacity: usageLoading ? .6 : 1, transition: 'opacity .15s ease' } },
                h(SectionHeading, { kind: 'usage', hint: h(Hint, { label: t('hintShow') }, t('usageNote')), actions: failTotal > 0 ? h(Chip, { tone: 'warn' }, `${t('statFailures')} ${failTotal}`) : null }, t('usageOverview')),
                h('div', { className: 'cb-metric-strip' },
                  ...[
                    ['calls', t('usageCallsInRange'), totals.calls ?? 0],
                    ['okCalls', t('usageSucceededCalls'), totals.okCalls ?? 0],
                    ['usageInput', t('usageInput'), fmtNum(inTok)],
                    ['usageCache', t('usageCache'), fmtNum(cacheTok)],
                    ['usageOutput', t('usageOutput'), fmtNum(outTok)]
                  ].map(([key, labelText, value]) =>
                    h('div', { key, className: 'cb-metric-item' },
                      h('div', { style: { fontSize: 11.5, color: T_MUTED } }, labelText),
                      h('div', { style: { fontSize: 20, fontWeight: 600, marginTop: 3, letterSpacing: '-.02em', color: T_TEXT, fontVariantNumeric: 'tabular-nums' } }, String(value))))),
                h('div', { style: { fontSize: 11.5, color: T_MUTED, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('span', null, translate(t, 'usageTotals', { calls: totals.calls ?? 0, input: inTok, output: outTok, read: cacheTok })),
                  status?.activeCalls > 0 ? h(Chip, { tone: 'ok' }, translate(t, 'active', { count: status.activeCalls })) : null,
                  status?.usage?.modelFallback ? h(Chip, { tone: 'warn' }, translate(t, 'modelFallbackNotice', { requested: status.usage.modelFallback.requested, used: status.usage.modelFallback.used })) : null),
                props.region === 'intl' && status?.usage ? h('div', { style: { fontSize: 11.5, color: T_MUTED } }, translate(t, 'outcomeTotals', { cancelled: status.usage.cancelledRequests ?? 0, offloads: status.usage.imageOffloadRequests ?? 0, images: status.usage.offloadImagesRequested ?? 0, history: status.usage.historyOffloadedImages ?? 0 })) : null),
              // 非对称主次双栏：左主栏承载趋势柱图与模型 Token 构成，右次栏承载缓存命中率与失败原因分布
              h('div', { className: 'cb-split-asymmetric' },
                h('div', { style: { display: 'grid', gap: 14, minWidth: 0 } },
                  buckets.length ? h('section', { style: sectionStyle() },
                    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                      h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, q?.bucketUnit === 'hour' ? t('usageTrendHourly') : t('usageTrendDaily')),
                      h(Segmented, {
                        ariaLabel: t('usageTrendMetricAria'),
                        value: usageChartMode,
                        onChange: setUsageChartMode,
                        options: [
                          { value: 'tokens', label: t('usageTrendByTokens') },
                          { value: 'calls', label: t('usageTrendByCalls') },
                          { value: 'duration', label: t('usageTrendByDuration') }
                        ]
                      })),
                    h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: 4, height: 108, paddingTop: 6, borderBottom: `1px solid ${T_LINE}` } },
                      ...buckets.map((b, idx) => {
                        const val = bucketVal(b)
                        const pct = val > 0 ? Math.max(5, Math.round((val / maxBucketVal) * 100)) : 2
                        const fill = val === 0 ? T_LINE : (b.errorCalls > 0 && b.errorCalls >= b.calls ? T_DANGER : T_ACCENT)
                        return h('div', {
                          key: b.key || idx,
                          className: 'cb-bar-col',
                          title: translate(t, 'usageBucketTooltip', {
                            key: b.key,
                            calls: b.calls,
                            errors: b.errorCalls,
                            input: b.inputTokens,
                            output: b.outputTokens,
                            avg: b.avgDurationMs
                          }),
                          style: {
                            flex: 1, minWidth: 4, height: `${pct}%`, borderRadius: '2px 2px 0 0',
                            background: fill, opacity: val > 0 ? .85 : .32,
                            transition: 'height .18s ease-out, opacity .12s ease-out'
                          }
                        })
                      })),
                    h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap', gap: 8 } },
                      h('span', null, `${buckets[0]?.label || ''} → ${buckets[buckets.length - 1]?.label || ''}`),
                      h('span', null, usageChartMode === 'tokens'
                        ? translate(t, 'usagePeakTokens', { val: fmtNum(maxBucketVal) })
                        : usageChartMode === 'calls'
                          ? translate(t, 'usagePeakCalls', { val: maxBucketVal })
                          : translate(t, 'usagePeakDuration', { val: maxBucketVal })))) : null,
                  perModel.length ? h('section', { style: sectionStyle() },
                    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                      h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('usageBreakdownTitle')),
                      h('div', { style: { display: 'flex', gap: 12, fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap' } },
                        h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: T_ACCENT, display: 'inline-block' } }), t('usageLegendUncached')),
                        h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: '#0d9488', display: 'inline-block' } }), t('usageLegendCache')),
                        h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: '#94a3b8', display: 'inline-block' } }), t('usageLegendOutput')))),
                    h('div', { style: { display: 'grid', gap: 10 } },
                      ...perModel.map((row) => {
                        const cache = Number(row.cacheReadTokens) || 0
                        const uncached = Math.max(0, (Number(row.inputTokens) || 0) - cache)
                        const out = Number(row.outputTokens) || 0
                        const tot = uncached + cache + out
                        const wUncached = (uncached / maxModelTok) * 100
                        const wCache = (cache / maxModelTok) * 100
                        const wOut = (out / maxModelTok) * 100
                        return h('div', { key: row.model, style: { display: 'grid', gap: 4 } },
                          h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 } },
                            h('code', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: T_TEXT } }, row.model),
                            h('span', { style: { color: T_MUTED, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, `${fmtNum(tot)} · ${row.calls ?? 0} ${t('usageCallsUnit')}`)),
                          h('svg', { width: '100%', height: 8, viewBox: '0 0 100 8', preserveAspectRatio: 'none', style: { display: 'block', borderRadius: 3, background: T_SOFT, overflow: 'hidden' } },
                            h('title', null, translate(t, 'usageModelBarTitle', { model: row.model, uncached, cache, out })),
                            wUncached > 0 ? h('rect', { x: 0, y: 0, width: wUncached, height: 8, fill: T_ACCENT }) : null,
                            wCache > 0 ? h('rect', { x: wUncached, y: 0, width: wCache, height: 8, fill: '#0d9488' }) : null,
                            wOut > 0 ? h('rect', { x: wUncached + wCache, y: 0, width: wOut, height: 8, fill: '#94a3b8' }) : null))
                      }))) : null),
                h('div', { style: { display: 'grid', gap: 14, minWidth: 0 } },
                  h('section', { style: { ...sectionStyle(), gap: 10 } },
                    h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('usageCacheHit')),
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 14 } },
                      h('svg', { width: 48, height: 48, viewBox: '0 0 42 42', 'aria-hidden': true, style: { flex: '0 0 auto' } },
                        h('circle', { cx: 21, cy: 21, r: ringR, fill: 'none', stroke: T_LINE, strokeWidth: 3.5 }),
                        h('circle', { cx: 21, cy: 21, r: ringR, fill: 'none', stroke: hitRatio >= 50 ? T_OK : T_ACCENT, strokeWidth: 3.5, strokeDasharray: `${(hitRatio / 100) * ringC} ${ringC}`, strokeLinecap: 'round', transform: 'rotate(-90 21 21)' })),
                      h('div', { style: { display: 'grid', gap: 3, minWidth: 0 } },
                        h('strong', { style: { fontSize: 22, fontWeight: 600, letterSpacing: '-.025em', color: T_TEXT, fontVariantNumeric: 'tabular-nums', lineHeight: 1.1 } }, `${hitRatio}%`),
                        h('span', { style: { fontSize: 11.5, color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, `${fmtNum(cacheTok)} / ${fmtNum(inTok)}`)))),
                  failRows.length ? h('section', { style: sectionStyle() },
                    h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('usageFailureBreakdown')),
                    h('div', { style: { display: 'grid', gap: 8 } },
                      ...failRows.map(([code, count]) => h('div', { key: code, style: { display: 'grid', gap: 3 } },
                        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 12 } },
                          h('code', { style: { color: T_WARN } }, code),
                          h('span', { style: { color: T_MUTED } }, translate(t, 'usageCountTimes', { count }))),
                        h('div', { style: { height: 4, borderRadius: 2, background: T_SOFT, overflow: 'hidden' } },
                          h('div', { style: { width: `${Math.round((count / maxFail) * 100)}%`, height: '100%', background: T_DANGER, opacity: .82 } })),
                        guidance(code) ? h('span', { style: { fontSize: 11.5, color: T_MUTED } }, guidance(code)) : null)))) : null)),
              // Card 5: Per-model table
              h('section', { style: sectionStyle() },
                h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('perModelTitle')),
                perModel.length
                  ? h('div', { style: { overflowX: 'auto' } }, h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 13 } },
                    h('thead', null, h('tr', null, ...['modelName', 'colCalls', 'usageInput', 'usageCache', 'usageOutput', 'multiplier'].map((key) => h('th', { key, scope: 'col', style: { ...thCellStyle, whiteSpace: 'nowrap' } }, t(key))))),
                    h('tbody', null, ...perModel.map((row) => {
                      const found = models.find((item) => item.id === row.model)
                      return h('tr', { key: row.model },
                        h('td', { style: cellStyle }, h('code', { style: { fontSize: 12, overflowWrap: 'anywhere' } }, row.model)),
                        h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.calls ?? 0)),
                        h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.inputTokens ?? 0)),
                        h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.cacheReadTokens ?? 0)),
                        h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.outputTokens ?? 0)),
                        h('td', { style: { ...cellStyle, whiteSpace: 'nowrap' } }, found && typeof found.multiplier === 'number' ? '×' + found.multiplier : t('unknown')))
                    }))))
                  : h(Notice, null, t('perModelEmpty'))),
              // Card 6: Filtered calls + recent failure cards
              h('section', { style: sectionStyle() },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                  h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, translate(t, 'usageRecentFiltered', { title: t('recentCallsTitle'), count: recent.length })),
                  h('button', { type: 'button', disabled: !recent.length, onClick: exportCallsCsv, style: { ...buttonStyle, padding: '4px 10px', fontSize: 12 } }, t('exportCsv'))),
                recent.length
                  ? h('div', { style: { display: 'grid', gap: 5 } }, ...recent.map((call, index) => h('div', { key: call.id || index, style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '7px 11px', border: `1px solid ${T_LINE}`, borderRadius: 6, fontSize: 12.5, background: 'transparent' } },
                    h('span', { style: { color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, formatTime(call.at)),
                    h('code', { style: { fontSize: 12, color: T_TEXT } }, call.model || t('unknown')),
                    h('span', { style: { color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, (call.durationMs ?? 0) + ' ms'),
                    h('span', { style: { color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, translate(t, 'usageTokensPair', { input: call.inputTokens ?? 0, output: call.outputTokens ?? 0 })),
                    h('span', { style: { flex: 1, minWidth: 4 } }),
                    h(Chip, { tone: call.state === 'error' ? 'warn' : 'ok' }, call.state === 'error' ? (call.errorCode || 'ERROR') : 'OK'))))
                  : h(Notice, null, t('noUsage')),
                lastCall?.state === 'error' && !(u.recentFailures?.length) ? h('div', { style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED } },
                  h(Notice, null, translate(t, 'lastFailed', { code: lastCall.errorCode ?? 'CLI_ERROR' })),
                  lastCall.errorMessage ? h(Notice, null, lastCall.errorMessage) : null,
                  guidance(lastCall.errorCode ?? 'CLI_ERROR') ? h(Notice, null, guidance(lastCall.errorCode ?? 'CLI_ERROR')) : null,
                  lastCall?.id ? h(Notice, null, translate(t, 'diagnosticId', { id: lastCall.id })) : null,
                  lastCall?.processDiagnostics ? h(Notice, null, translate(t, 'timeoutDetail', { seconds: Number.isFinite(lastCall.processDiagnostics.elapsedMs) ? (lastCall.processDiagnostics.elapsedMs / 1000).toFixed(2) : t('sizeUnknown'), stdout: sizeValue(lastCall.processDiagnostics.stdoutBytes), stderr: sizeValue(lastCall.processDiagnostics.stderrBytes) })) : null,
                  (lastCall?.processDiagnostics?.channel === 'image-jsonl' || props.region === 'intl' && lastCall?.processDiagnostics?.streamReason) ? h(Notice, null, regionProcessNote(lastCall.processDiagnostics)) : null,
                  lastCall?.responseDiagnostics ? h(Notice, null, responseNote(lastCall.responseDiagnostics)) : null,
                  budgetNote(lastCall?.diagnostics) ? h(Notice, null, budgetNote(lastCall.diagnostics)) : null) : null,
                u.recentFailures?.length ? h('details', { open: true, style: { marginTop: 4 } },
                  h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13.5, color: T_TEXT, marginBottom: 8 } }, `${t('recentFailures')} (${u.recentFailures.length})`),
                  h('div', { style: { display: 'grid', gap: 10, marginTop: 8 } },
                    ...u.recentFailures.map((failure, index) => {
                      const techLines = [
                        failure.id ? translate(t, 'diagnosticId', { id: failure.id }) : null,
                        budgetNote(failure.diagnostics),
                        (failure.processDiagnostics?.channel === 'image-jsonl' || (props.region === 'intl' && failure.processDiagnostics?.streamReason)) ? regionProcessNote(failure.processDiagnostics) : null,
                        failure.responseDiagnostics?.structuredOutputType ? nativeNote(failure.responseDiagnostics) : null,
                        failure.responseDiagnostics ? responseNote(failure.responseDiagnostics) : null
                      ].filter(Boolean)
                      return h('div', { key: failure.id || index, style: { border: `1px solid ${T_LINE}`, borderLeft: `2px solid ${T_DANGER}`, borderRadius: 6, padding: '10px 14px', background: 'transparent', display: 'grid', gap: 6 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 } },
                            h(Chip, { tone: 'warn' }, failure.errorCode || 'CLI_ERROR'),
                            h('code', { style: { fontSize: 12.5, fontWeight: 600, color: T_TEXT, overflowWrap: 'anywhere' } }, failure.model || t('unknown'))),
                          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                            h('span', { style: { fontSize: 12, color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, formatTime(failure.at)),
                            failure.id ? h('button', { type: 'button', style: { ...buttonStyle, padding: '2px 8px', fontSize: 11.5 }, onClick: async () => { try { await navigator.clipboard.writeText(failure.id); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('copyIdBtn')) : null)),
                        failure.errorMessage ? h('div', { style: { fontSize: 13, color: T_TEXT, lineHeight: 1.5, overflowWrap: 'anywhere' } }, failure.errorMessage) : null,
                        failure.errorCode === 'CLI_TIMEOUT' && (failure.diagnostics?.cliInputBytes || failure.diagnostics?.promptBytes)
                          ? h('div', { style: { fontSize: 12, color: T_WARN, lineHeight: 1.45 } }, (() => {
                            const bytes = Number(failure.diagnostics.cliInputBytes || failure.diagnostics.promptBytes) || 0
                            const mb = (bytes / (1024 * 1024)).toFixed(2)
                            const msgs = failure.diagnostics.messageCount ?? '?'
                            const tls = failure.diagnostics.toolCount ?? '?'
                            return translate(t, 'failureRequestSize', { mb, msgs, tools: tls })
                          })())
                          : null,
                        (() => {
                          const pd = failure.processDiagnostics || {}
                          const rd = failure.responseDiagnostics || {}
                          const parts = []
                          if (Number.isFinite(pd.firstByteMs)) parts.push(translate(t, 'failureFirstByte', { sec: (pd.firstByteMs / 1000).toFixed(2) }))
                          else if (Number.isFinite(pd.elapsedMs) && (failure.errorCode === 'CLI_TIMEOUT' || failure.errorCode === 'ABORTED')) parts.push(translate(t, 'failureNoFirstByte', { sec: (pd.elapsedMs / 1000).toFixed(2) }))
                          if (pd.streamPhase) parts.push(translate(t, 'failureStreamPhase', { phase: pd.streamPhase }))
                          if (rd.noticeClass && rd.noticeClass !== 'none') parts.push(translate(t, 'failureNoticeClass', { cls: rd.noticeClass }))
                          return parts.length ? h('div', { style: { fontSize: 12, color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, parts.join(' · ')) : null
                        })(),
                        guidance(failure.errorCode) ? h('div', { style: { fontSize: 12, color: T_MUTED, lineHeight: 1.5 } }, guidance(failure.errorCode)) : null,
                        techLines.length ? h('details', { style: { marginTop: 2 } },
                          h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED } }, t('technicalDiagnostics')),
                          h('div', { style: { display: 'grid', gap: 4, marginTop: 6, padding: '8px 10px', borderRadius: 6, background: T_SOFT, fontSize: 11.5, color: T_MUTED, lineHeight: 1.5 } },
                            ...techLines.map((line, i) => h('div', { key: i, style: { overflowWrap: 'anywhere' } }, line)))) : null)
                    }))) : null))
          })()),
        h('div', { style: { display: activeSection === 'logs' ? 'grid' : 'none', gap: 16, minWidth: 0 }, 'aria-label': t('logsTitle') },
          (() => {
            const captureArmed = status?.logs?.captureArmed === true
            const entries = memoLogs.entries
            const cancelledEntryCount = memoLogs.cancelledEntryCount
            const shownEntries = memoLogs.shownEntries
            return h(React.Fragment, null,
              // Card 1: Diagnostic logs overview & controls
              h('section', { style: sectionStyle() },
                h(SectionHeading, { kind: 'diagnostics', hint: h(Hint, { label: t('hintShow') }, t('logsNote')), actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                  h(Chip, { tone: 'plain' }, t('logsBadgeLocalOnly')),
                  h(Chip, { tone: 'plain' }, t('logsBadgeNoBodies'))) }, t('logsTitle')),
                h('div', { className: 'cb-metric-strip' },
                  ...[['metricEntries', status?.logs?.entries ?? 0], ['metricFailures', status?.logs?.failures ?? 0], ['metricSamples', status?.logs?.samples ?? 0], ['metricSamplesRedacted', status?.logs?.requestSamples ?? 0]].map(([key, value]) =>
                    h('div', { key, className: 'cb-metric-item' },
                      h('span', { style: { fontSize: 11.5, color: T_MUTED, display: 'block' } }, t(key)),
                      h('strong', { style: { fontSize: 20, fontWeight: 600, letterSpacing: '-.02em', color: T_TEXT, fontVariantNumeric: 'tabular-nums', display: 'block', marginTop: 2 } }, String(value))))),
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
                  h('span', { style: { fontSize: 13, fontWeight: 600, color: T_TEXT } }, t('logLevel')),
                  h(Segmented, {
                    ariaLabel: t('logLevel'),
                    disabled: busy || prefBusy || !!action || dirty || readOnly,
                    value: draft.logLevel ?? 'info',
                    onChange: (level) => savePref('logLevel', level),
                    options: ['error', 'info', 'debug'].map((level) => ({ value: level, label: t('logLevel' + level[0].toUpperCase() + level.slice(1)) }))
                  }),
                  h(Hint, { label: t('hintShow') }, t('logLevelNote')),
                  h('span', { style: { fontSize: 12, color: T_MUTED, display: 'inline-flex', alignItems: 'center', gap: 6 } },
                    translate(t, 'networkFacts', { proxy: status?.proxyUrl || status?.network?.proxy || t('unknown'), ca: status?.network?.caFile || t('unknown'), node: status?.network?.nodeMajor ?? '?' }),
                    h(Hint, { label: t('hintShow') }, t('networkHint')))),
                h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } },
                  logReport
                    ? h('button', { type: 'button', disabled: logBusy, style: primaryButtonStyle, onClick: () => logAction('view') }, t('logsRefreshBtn'))
                    : null,
                  h('button', { type: 'button', disabled: logBusy, style: logReport ? buttonStyle : primaryButtonStyle, onClick: () => { logSeq.current += 1; if (logReport) { setLogCollapsed(true); setLogReport(null); setLogBusy(false) } else { setLogCollapsed(false); logAction('view') } } }, logReport ? t('hideLogs') : t('viewLogs')),
                  h('button', { type: 'button', disabled: logBusy, style: buttonStyle, onClick: () => logAction('exportLogs') }, t('exportLogs')),
                  h('button', { type: 'button', disabled: logBusy, style: buttonStyle, onClick: () => logAction('exportDetailedLogs') }, t('exportDetailed')),
                  h('button', { type: 'button', disabled: logBusy, style: { ...buttonStyle, borderColor: captureArmed ? T_WARN : undefined }, onClick: () => logAction(captureArmed ? 'cancelCapture' : 'armCapture') }, t(captureArmed ? 'cancelCapture' : 'armCapture')),
                  confirmClear
                    ? h(React.Fragment, null,
                        h('button', { type: 'button', disabled: logBusy, style: dangerButtonStyle, onClick: () => logAction('clearLogs') }, t('confirmClear')),
                        h('button', { type: 'button', disabled: logBusy, style: buttonStyle, onClick: () => setConfirmClear(false) }, t('cancelClear')))
                    : h('button', { type: 'button', disabled: logBusy, style: buttonStyle, onClick: () => setConfirmClear(true) }, t('clearLogs')))),
              // Card 2: Basic logs timeline (auto-loaded & expanded by default)
              h('section', { style: sectionStyle() },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' } },
                  h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('logConsoleTitle')),
                  h(Chip, { tone: 'plain' }, translate(t, 'logsRecentCount', { count: entries.length }))),
                logReport ? h('div', { style: { display: 'grid', gap: 10 } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h(Segmented, {
                      ariaLabel: t('logsFilterAria'),
                      value: logFilterState,
                      onChange: setLogFilterState,
                      options: [['all', t('logsFilterAll')], ['error', t('logsFilterError')], ['cancelled', t('logsFilterCancelled')], ['offload', t('logsFilterOffload')]].map(([value, label]) => ({ value, label }))
                    }),
                    h('button', { type: 'button', 'aria-pressed': logHideCancelled, onClick: () => setLogHideCancelled(v => !v), style: { ...buttonStyle, padding: '4px 10px', fontSize: 12, borderColor: logHideCancelled ? T_BRAND : T_LINE_STRONG, background: logHideCancelled ? T_SUBTLE : undefined, color: logHideCancelled ? T_BRAND : T_TEXT } }, translate(t, logHideCancelled ? 'logsCancelledHidden' : 'logsHideCancelled', { count: cancelledEntryCount })),
                    h('input', { type: 'search', value: logFilterQuery, onChange: (e) => setLogFilterQuery(e.target.value), placeholder: t('logsFilterPlaceholder'), style: { ...inputStyle(), flex: '1 1 180px', maxWidth: 280, padding: '5px 10px', fontSize: 12 } }),
                    h('span', { style: { flex: 1, minWidth: 4 } }),
                    h('button', { type: 'button', style: { ...buttonStyle, padding: '4px 10px', fontSize: 12 }, onClick: () => setLogViewRaw(v => !v) }, t(logViewRaw ? 'logsTimelineView' : 'logsRawJsonView')),
                    h('button', { type: 'button', style: { ...buttonStyle, padding: '4px 10px', fontSize: 12 }, onClick: async () => { try { await navigator.clipboard.writeText(logReportJson || JSON.stringify(logReport, null, 2)); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('logsCopyJson'))),
                  logViewRaw
                    ? h('pre', { style: { ...inputStyle(), maxHeight: 380, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 } }, logReportJson)
                    : (shownEntries.length
                      ? h('div', { style: { display: 'grid', gap: 6, maxHeight: 420, overflowY: 'auto', paddingRight: 2 } },
                          ...shownEntries.slice(0, 80).map((entry, idx) => h(LogTimelineEntry, {
                            key: entry.id || idx, entry, t, formatTime, guidance, inputStyle, buttonStyle,
                            onCopyNotice: onCopyLogOk,
                            onCopyFail: onCopyLogFail
                          })))
                      : h(EmptyState, {
                          icon: 'logs',
                          title: entries.length === 0 ? t('logConsoleEmpty') : t('noMatches'),
                          actionLabel: entries.length > 0 && (logFilterState !== 'all' || logFilterQuery || logHideCancelled) ? t('clearSelection') : '',
                          onAction: () => { setLogFilterState('all'); setLogFilterQuery(''); setLogHideCancelled(false) }
                        })))
                  : (logBusy
                    ? h('div', { 'aria-label': t('logLoadingLabel'), style: { display: 'grid', gap: 8 } },
                        h(Skeleton, { height: 38 }),
                        h(Skeleton, { height: 38 }),
                        h(Skeleton, { height: 38 }))
                    : h(EmptyState, { icon: 'logs', title: t('logConsoleEmpty') }))),
              // Card 3: 按需加载的问题反馈打包器（默认收起零挂载，点击展开时才实例化 IssueFeedback 与 feedbackKit）
              h('section', { style: sectionStyle() },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
                  h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('feedbackTitle')),
                  h('button', { type: 'button', style: buttonStyle, onClick: () => setFeedbackOpen((v) => !v) }, t(feedbackOpen ? 'hideFeedbackTool' : 'openFeedbackTool'))),
                feedbackOpen
                  ? h(IssueFeedback, { t, region: props.region ?? 'cn', statusUrl, diagnosticsUrl: props.diagnosticsUrl ?? DIAGNOSTICS_PATH, config: value, dirty, active: activeSection === 'logs' && props.activeRegion !== false })
                  : null))
          })()),
        dirty && !readOnly ? h('div', { style: { position: 'sticky', bottom: 12, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '9px 14px', borderRadius: 8, border: `1px solid ${T_BRAND}`, background: 'var(--dsw-alias-background-primary, Canvas)', boxShadow: '0 6px 20px rgba(0,0,0,.16)' } },
          h('span', { style: { fontSize: 13, fontWeight: 500, color: T_TEXT } }, t('saveFirst')),
          h('div', { style: { display: 'flex', gap: 8 } },
            h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => { setDraft({ ...value }); setDirty(false); clearNotice(); setNetProbe(null) } }, t('discardChanges')),
            h('button', { type: 'button', disabled: busy || !!action, style: primaryButtonStyle, onClick: save }, busy ? t('saving') : t('save')))) : null,
        notice ? h('div', { role: noticeTone === 'error' ? 'alert' : 'status', 'aria-live': noticeTone === 'error' ? 'assertive' : 'polite', style: { position: 'fixed', right: 20, bottom: dirty && !readOnly ? 76 : 20, zIndex: 40, maxWidth: 'min(460px, calc(100vw - 40px))', maxHeight: 280, overflowY: 'auto', display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 13px', borderRadius: 8, border: `1px solid ${noticeTone === 'error' ? 'rgba(220,38,38,.45)' : noticeTone === 'ok' ? 'rgba(22,163,74,.40)' : T_LINE_STRONG}`, background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT, boxShadow: '0 8px 24px rgba(0,0,0,.20)', fontSize: 12.5, lineHeight: 1.5, transition: 'bottom .15s ease-out' } },
          h('span', { style: { flex: 1, overflowWrap: 'anywhere', whiteSpace: 'pre-line' } }, notice),
          h('button', { type: 'button', 'aria-label': t('accountLoginCancel'), onClick: clearNotice, style: { border: 0, background: 'transparent', color: T_MUTED, cursor: 'pointer', fontSize: 14, padding: '0 4px', lineHeight: 1.2 } }, '×')) : null,
        h('footer', { style: { paddingTop: 10, borderTop: `1px solid ${T_LINE}`, fontSize: 11.5, color: T_MUTED } }, h(Notice, null, t('toolNote')))))
    }

