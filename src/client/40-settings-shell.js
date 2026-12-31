    // 设置页主壳组件：统筹配置草稿、/status 状态轮询、页面级操作与多页签路由调度
    function CodeBuddySettingsPage(props) {
      useScopedStyles()
      const { t, statusUrl } = props
      const region = props.region ?? 'cn'
      const actionUrl = props.actionUrl ?? ACTION_PATH
      const diagnosticsUrl = props.diagnosticsUrl ?? DIAGNOSTICS_PATH
      const accountsUrl = props.accountsUrl ?? ACCOUNTS_PATH
      const usageUrl = props.usageUrl ?? ('/plugins/dsh-codebuddy-cli-' + region + '/usage')
      const officialHome = props.officialHome ?? 'https://www.codebuddy.cn'
      const form = props.form ?? props.legacyForm
      const snapshot = useFormSnapshot(form)
      const value = snapshot?.value ?? {}
      const snapshotReady = snapshot?.status === 'ready'
      const readOnly = snapshot?.status !== 'ready' || snapshot?.writable !== true

      const [draft, setDraft] = React.useState(() => ({ ...value }))
      const [dirty, setDirty] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [rewriteBusy, setRewriteBusy] = React.useState(false)
      const [captureBusy, setCaptureBusy] = React.useState(false)
      const [prefBusyKey, setPrefBusyKey] = React.useState('')
      const prefBusy = Boolean(prefBusyKey)
      const [toast, setToast] = React.useState({ text: '', tone: 'info', seq: 0 })
      const notice = toast.text
      const noticeTone = toast.tone
      const noticeSeq = toast.seq
      const [status, setStatus] = React.useState()
      const [checking, setChecking] = React.useState(false)
      const [netProbeBusy, setNetProbeBusy] = React.useState(false)
      const [netProbe, setNetProbe] = React.useState(null)
      const [action, setAction] = React.useState('')
      const [activeSection, setActiveSection] = React.useState('connection')

      const lastStatusJsonRef = React.useRef('')
      const lastStatusEtagRef = React.useRef('')
      const mountedRef = React.useRef(true)
      const abortControllersRef = React.useRef(null)
      if (!abortControllersRef.current) abortControllersRef.current = new Set()
      const timersRef = React.useRef(null)
      if (!timersRef.current) timersRef.current = new Set()
      const actionRef = React.useRef(action)
      actionRef.current = action
      const triggerPollRef = React.useRef(null)
      const tabRefs = React.useRef({})

      // 单一状态对象原子更新文本、语义色与序号，杜绝异步批处理撕裂并触发 useEffect 误重置 tone
      const showOk = React.useCallback((msg) => setToast((old) => ({ text: msg, tone: 'ok', seq: old.seq + 1 })), [])
      const showError = React.useCallback((msg) => setToast((old) => ({ text: msg, tone: 'error', seq: old.seq + 1 })), [])
      const showInfo = React.useCallback((msg) => setToast((old) => ({ text: msg, tone: 'info', seq: old.seq + 1 })), [])
      const clearNotice = React.useCallback(() => setToast((old) => ({ text: '', tone: 'info', seq: old.seq })), [])

      // 对 /status 轮询与操作回包做摘要去重，内容未变时跳过 setStatus 避免无意义重绘；非轮询更新默认清零 ETag
      const applyStatus = React.useCallback((next, etag = '') => {
        lastStatusEtagRef.current = typeof etag === 'string' ? etag : ''
        let serialized = ''
        try { serialized = JSON.stringify(next) } catch { serialized = '' }
        if (serialized && serialized === lastStatusJsonRef.current) return
        lastStatusJsonRef.current = serialized
        setStatus(next)
      }, [])

      React.useEffect(() => {
        if (!dirty && snapshot?.status === 'ready') setDraft({ ...snapshot.value })
      }, [snapshot?.status, snapshot?.revision, snapshot?.value, dirty])

      // 统一托管延迟定时器，组件卸载时自动清理避免内存与回调残留
      const scheduleTimer = React.useCallback((fn, ms) => {
        const timers = timersRef.current
        const id = setTimeout(() => {
          timers.delete(id)
          if (mountedRef.current) fn()
        }, ms)
        timers.add(id)
        return id
      }, [])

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

      const fetchBounded = React.useCallback(async (url, init = {}, timeoutMs = 25000) => {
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
      }, [])

      const sleepBounded = React.useCallback((ms) => new Promise((resolve) => {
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
      }), [scheduleTimer])

      // 移除 action 依赖，避免操作启动/结束反复销毁重建轮询定时器或中止在途请求
      const statusSeqRef = React.useRef(0)
      React.useEffect(() => {
        lastStatusEtagRef.current = ''
        if (!snapshotReady || props.activeRegion === false) return
        let inFlightController = null
        let disposed = false
        let timer = null
        const nextDelay = () => (actionRef.current ? 1500 : 10000)
        const scheduleNext = (delayMs = nextDelay()) => {
          if (disposed || (typeof document !== 'undefined' && document.hidden === true)) return
          if (timer) clearTimeout(timer)
          timer = setTimeout(refresh, delayMs)
        }
        const refresh = () => {
          if (disposed || (typeof document !== 'undefined' && document.hidden === true)) return
          const seq = ++statusSeqRef.current
          if (inFlightController) { try { inFlightController.abort() } catch {} }
          const reqController = typeof AbortController === 'function' ? new AbortController() : null
          inFlightController = reqController
          const reqTimeout = reqController ? setTimeout(() => { try { reqController.abort() } catch {} }, 15000) : null
          const reqHeaders = lastStatusEtagRef.current ? { 'If-None-Match': lastStatusEtagRef.current } : undefined
          fetch(statusUrl, { ...(reqController ? { signal: reqController.signal } : {}), ...(reqHeaders ? { headers: reqHeaders } : {}), cache: 'no-store' })
            .then((response) => {
              if (response.status === 304) return null
              if (!response.ok) return Promise.reject(new Error('status unavailable'))
              const nextEtag = typeof response.headers?.get === 'function' ? (response.headers.get('etag') || '') : ''
              return response.json().then((result) => ({ result, nextEtag }))
            })
            .then((payload) => {
              if (!payload) return
              if (!disposed && mountedRef.current && statusSeqRef.current === seq && isStatus(payload.result)) {
                applyStatus(payload.result, payload.nextEtag)
              }
            })
            .catch(() => {})
            .finally(() => {
              if (reqTimeout) clearTimeout(reqTimeout)
              if (inFlightController === reqController) inFlightController = null
              scheduleNext()
            })
        }
        triggerPollRef.current = () => {
          if (!inFlightController) scheduleNext(1500)
        }
        refresh()
        const onVis = () => {
          if (document.hidden) {
            if (timer) { clearTimeout(timer); timer = null }
          } else {
            refresh()
          }
        }
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVis)
        }
        return () => {
          disposed = true
          triggerPollRef.current = null
          statusSeqRef.current++
          if (timer) clearTimeout(timer)
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVis)
          }
          if (inFlightController) { try { inFlightController.abort() } catch {} }
        }
      }, [statusUrl, snapshotReady, props.activeRegion, applyStatus])

      React.useEffect(() => {
        if (action && typeof triggerPollRef.current === 'function') triggerPollRef.current()
      }, [action])

      const saveRef = React.useRef(null)
      React.useEffect(() => {
        if (!notice) return
        // 错误类通知保持常驻直到用户主动关闭，避免短错误在阅读或复制前自动消失
        if (noticeTone === 'error' || notice.includes('\n') || notice.length > 48) return
        const timer = setTimeout(() => { clearNotice() }, 4500)
        return () => clearTimeout(timer)
      }, [notice, noticeTone, noticeSeq, clearNotice])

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

      const guidance = React.useCallback((code) => {
        if (!code) return ''
        const key = 'fix_' + code
        const text = t(key)
        return text === key ? '' : text
      }, [t])
      const onCopyLogOk = React.useCallback(() => showOk(t('copied')), [t, showOk])
      const onCopyLogFail = React.useCallback(() => showError(t('actionFailed')), [t, showError])

      const modelCounts = React.useMemo(() => {
        const list = Array.isArray(status?.catalog?.models) ? status.catalog.models : []
        const hidden = new Set(Array.isArray(status?.modelPreferences?.hidden) ? status.modelPreferences.hidden : [])
        return { total: list.length, enabled: list.filter((item) => !hidden.has(item.id)).length }
      }, [status?.catalog?.models, status?.modelPreferences?.hidden])

      const edit = React.useCallback((key, next) => {
        setDirty(true); clearNotice(); if (key === 'proxyUrl') setNetProbe(null); setDraft((old) => ({ ...old, [key]: next }))
      }, [clearNotice])

      const commit = React.useCallback(async (patch) => {
        const current = typeof form?.getSnapshot === 'function' ? form.getSnapshot() : snapshot
        if (typeof form?.mutate === 'function') {
          await form.mutate(Object.entries(patch).map(([key, next]) => ({ op: 'set', path: [key], value: next })), current?.revision)
        } else {
          for (const [key, next] of Object.entries(patch)) if (!await form.set(key, next)) throw new Error('rejected')
        }
      }, [form, snapshot])

      const postAction = React.useCallback(async (name, extra) => {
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
      }, [actionUrl, fetchBounded, applyStatus])

      const save = React.useCallback(async () => {
        if (busy || snapshot?.writable === false) return
        setBusy(true); clearNotice()
        try {
          const changed = Object.fromEntries(['cliPath', 'configDir', 'model', 'effort', 'timeoutMs', 'firstByteTimeoutMs', 'maxConcurrency', 'maxContextWindow', 'keepRecentTrim', 'maxToolResultChars', 'proxyUrl']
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
            const rawFb = Object.hasOwn(changed, 'firstByteTimeoutMs') ? String(changed.firstByteTimeoutMs).trim() : null
            const effFirstByte = Object.hasOwn(changed, 'firstByteTimeoutMs') ? (rawFb === '' ? Number.NaN : Number(rawFb)) : Number(value.firstByteTimeoutMs ?? 0)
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
              const rawMc = String(changed.maxConcurrency).trim()
              const mc = rawMc === '' ? Number.NaN : Number(rawMc)
              if (!Number.isSafeInteger(mc) || mc < 0 || mc > 32) {
                showError(translate(t, 'preflightFailed', { item: t('maxConcurrency'), code: 'PREFLIGHT_MAX_CONCURRENCY' }) + (guidance('PREFLIGHT_MAX_CONCURRENCY') ? ' ' + guidance('PREFLIGHT_MAX_CONCURRENCY') : ''))
                return
              }
              changed.maxConcurrency = mc
            }
            if (Object.hasOwn(changed, 'maxContextWindow')) {
              const rawMcw = String(changed.maxContextWindow).trim()
              const mcw = rawMcw === '' ? Number.NaN : Number(rawMcw)
              if (!Number.isSafeInteger(mcw) || (mcw !== 0 && (mcw < 16000 || mcw > 2000000))) {
                showError(translate(t, 'preflightFailed', { item: t('maxContextWindowLabel'), code: 'PREFLIGHT_MAX_CONTEXT_WINDOW' }) + (guidance('PREFLIGHT_MAX_CONTEXT_WINDOW') ? ' ' + guidance('PREFLIGHT_MAX_CONTEXT_WINDOW') : ''))
                return
              }
              changed.maxContextWindow = mcw
            }
            if (Object.hasOwn(changed, 'keepRecentTrim')) {
              const rawKrt = String(changed.keepRecentTrim).trim()
              const krt = rawKrt === '' ? Number.NaN : Number(rawKrt)
              if (!Number.isSafeInteger(krt) || krt < 4 || krt > 200) {
                showError(translate(t, 'preflightFailed', { item: t('keepRecentTrimLabel'), code: 'PREFLIGHT_KEEP_RECENT_TRIM' }) + (guidance('PREFLIGHT_KEEP_RECENT_TRIM') ? ' ' + guidance('PREFLIGHT_KEEP_RECENT_TRIM') : ''))
                return
              }
              changed.keepRecentTrim = krt
            }
            if (Object.hasOwn(changed, 'maxToolResultChars')) {
              const rawMtrc = String(changed.maxToolResultChars).trim()
              const mtrc = rawMtrc === '' ? Number.NaN : Number(rawMtrc)
              if (!Number.isSafeInteger(mtrc) || mtrc < 200 || mtrc > 50000) {
                showError(translate(t, 'preflightFailed', { item: t('maxToolResultCharsLabel'), code: 'PREFLIGHT_MAX_TOOL_RESULT_CHARS' }) + (guidance('PREFLIGHT_MAX_TOOL_RESULT_CHARS') ? ' ' + guidance('PREFLIGHT_MAX_TOOL_RESULT_CHARS') : ''))
                return
              }
              changed.maxToolResultChars = mtrc
            }
            const needsPreflight = ['cliPath', 'configDir', 'timeoutMs', 'firstByteTimeoutMs', 'maxConcurrency', 'proxyUrl', 'maxContextWindow', 'keepRecentTrim', 'maxToolResultChars'].some((key) => Object.hasOwn(changed, key))
            if (needsPreflight) {
              const response = await fetchBounded(actionUrl, {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
                body: JSON.stringify({
                  action: 'preflight',
                  cliPath: Object.hasOwn(changed, 'cliPath') ? draft.cliPath : '',
                  configDir: Object.hasOwn(changed, 'configDir') ? draft.configDir : '',
                  timeoutMs: effTimeout,
                  firstByteTimeoutMs: effFirstByte,
                  ...(Object.hasOwn(changed, 'maxConcurrency') ? { maxConcurrency: changed.maxConcurrency } : {}),
                  ...(Object.hasOwn(changed, 'maxContextWindow') ? { maxContextWindow: changed.maxContextWindow } : {}),
                  ...(Object.hasOwn(changed, 'keepRecentTrim') ? { keepRecentTrim: changed.keepRecentTrim } : {}),
                  ...(Object.hasOwn(changed, 'maxToolResultChars') ? { maxToolResultChars: changed.maxToolResultChars } : {}),
                  proxyUrl: Object.hasOwn(changed, 'proxyUrl') ? draft.proxyUrl : ''
                }), cache: 'no-store'
              }, 15000)
              if (!response.ok) throw new Error('preflight unavailable')
              const report = await response.json()
              if (!mountedRef.current) return
              if (report && report.ok === false) {
                const failed = (report.checks || []).find((check) => !check.ok) || {}
                const fieldLabels = {
                  proxyUrl: t('proxyUrlLabel'),
                  firstByteTimeoutMs: t('firstByteTimeoutLabel'),
                  maxConcurrency: t('maxConcurrency'),
                  maxContextWindow: t('maxContextWindowLabel'),
                  keepRecentTrim: t('keepRecentTrimLabel'),
                  maxToolResultChars: t('maxToolResultCharsLabel'),
                  timeoutMs: t('timeoutMs'),
                  cliPath: t('cliPath'),
                  configDir: t('configDir')
                }
                const itemLabel = fieldLabels[failed.key] ?? t('cliPath')
                showError(translate(t, 'preflightFailed', { item: itemLabel, code: failed.code || 'CLI_ERROR' }) + (guidance(failed.code) ? ' ' + guidance(failed.code) : ''))
                return
              }
            }
            await commit(changed)
          }
          if (!mountedRef.current) return
          setDirty(false); showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setBusy(false) }
      }, [busy, snapshot?.writable, draft, value, actionUrl, t, guidance, fetchBounded, commit, clearNotice, showOk, showError])
      saveRef.current = save

      const saveRewrite = React.useCallback(async (next) => {
        if (busy || rewriteBusy || dirty || snapshot?.writable === false) return
        setRewriteBusy(true); clearNotice()
        try {
          await commit({ rewriteClientNames: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, rewriteClientNames: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setRewriteBusy(false) }
      }, [busy, rewriteBusy, dirty, snapshot?.writable, commit, clearNotice, showOk, showError, t])

      const saveCapture = React.useCallback(async (next) => {
        if (busy || captureBusy || dirty || snapshot?.writable === false) return
        setCaptureBusy(true); clearNotice()
        try {
          await commit({ captureRequestSamples: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, captureRequestSamples: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setCaptureBusy(false) }
      }, [busy, captureBusy, dirty, snapshot?.writable, commit, clearNotice, showOk, showError, t])

      const savePref = React.useCallback(async (key, next) => {
        if (busy || prefBusy || dirty || snapshot?.writable === false) return
        setPrefBusyKey(key); clearNotice()
        try {
          await commit({ [key]: next })
          if (!mountedRef.current) return
          setDraft((old) => ({ ...old, [key]: next }))
          showOk(t('saved'))
        } catch { if (mountedRef.current) showError(t('saveFailed')) } finally { if (mountedRef.current) setPrefBusyKey('') }
      }, [busy, prefBusy, dirty, snapshot?.writable, commit, clearNotice, showOk, showError, t])

      const refreshModels = React.useCallback(async () => {
        if (action || dirty) return
        setAction('refreshModels'); clearNotice()
        try {
          const result = await postAction('refreshModels')
          if (!mountedRef.current) return
          if (result.catalog?.errorMessage) showError(result.catalog.errorMessage)
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }, [action, dirty, clearNotice, postAction, showError, t])

      const setup = React.useCallback(async () => {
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
            const diag = result.setup?.installDiagnostics
            const diagLine = diag && (diag.npmErrorCode || diag.scriptErrorCode)
              ? '\n' + translate(t, 'setupDiagnostics', { npm: diag.npmErrorCode || '-', script: diag.scriptErrorCode || '-' })
              : ''
            showError((result.setup?.message || t('actionFailed')) + diagLine)
            return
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
      }, [action, dirty, snapshot?.writable, statusUrl, clearNotice, postAction, sleepBounded, fetchBounded, applyStatus, commit, showOk, showError, t])

      const checkCli = React.useCallback(async () => {
        if (checking || action || dirty) return
        setChecking(true)
        try {
          const response = await fetchBounded(`${statusUrl}?checkCli=1`, { cache: 'no-store' }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) throw new Error('status unavailable')
          applyStatus(result)
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setChecking(false) }
      }, [checking, action, dirty, statusUrl, fetchBounded, applyStatus, showError, t])

      const probeNetwork = React.useCallback(async () => {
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
      }, [netProbeBusy, action, actionUrl, draft.proxyUrl, clearNotice, fetchBounded, t])

      const copyLogin = React.useCallback(async () => {
        try { await copyText(status?.loginCommand || ''); showOk(t('copiedLoginCommand')) }
        catch { showInfo(t('loginHelp')) }
      }, [status?.loginCommand, showOk, showInfo, t])

      const accountAction = React.useCallback(async (name, id, extra) => {
        if (action || dirty || snapshot?.writable !== true) return false
        setAction('accounts'); clearNotice()
        try {
          const response = await fetchBounded(accountsUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, ...(name === 'rotation' ? {} : { id }), ...extra }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return false
          if (!response.ok || !isStatus(result)) { showError(typeof result.message === 'string' ? result.message : t('actionFailed')); return false }
          applyStatus(result)
          if (name === 'remove') showOk(t('accountRemoved'))
          if (name === 'prepareLogin') showOk(t('accountAdded'))
          if (name === 'rotation') showOk(t('saved'))
          return true
        } catch {
          if (mountedRef.current) showError(t('actionFailed'))
          return false
        } finally {
          if (mountedRef.current) setAction('')
        }
      }, [action, dirty, snapshot?.writable, accountsUrl, clearNotice, fetchBounded, applyStatus, showOk, showError, t])

      const onRotationChange = React.useCallback((next) => accountAction('rotation', null, { mode: next ? 'quota' : 'off' }), [accountAction])
      const revealCliPath = React.useCallback(() => {
        setActiveSection('connection')
        const scope = document.querySelector(`[data-region="${region}"]`) || document
        const panel = scope.querySelector('[data-cli-advanced]')
        if (panel) panel.open = true
        scheduleTimer(() => {
          const input = scope.querySelector('[data-cli-path]')
          if (!input) return
          input.scrollIntoView({ block: 'center' })
          input.focus()
        }, 80)
      }, [region, scheduleTimer])
      const onGoToRewrite = React.useCallback((go) => {
        setActiveSection('connection')
        scheduleTimer(go, 60)
      }, [scheduleTimer])

      if (props.view === 'summary') return t('intro')
      if (!snapshotReady) {
        return h('div', { className: 'cb-ui', style: { padding: 24, overflowY: 'auto', height: '100%', boxSizing: 'border-box' } },
          h(Notice, null, t('feedbackReadOnly')),
          h(IssueFeedback, { t, region, statusUrl, diagnosticsUrl, config: {}, active: props.activeRegion !== false }))
      }

      const groups = ['connection', 'models', 'accounts', 'usage', 'logs']

      return h('div', { className: 'cb-ui cb-shell' },
        h('div', { className: 'cb-container' },
          h('header', { className: 'cb-header' },
            h('div', { className: 'cb-header-brand' },
              h('div', { className: 'cb-brand-mark', 'aria-hidden': true }, h(Icon, { kind: 'brand', size: 18 })),
              h('div', { style: { display: 'grid', gap: 2, minWidth: 0 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('h1', { className: 'cb-title' }, t('sidebarEntry')),
                  status?.pluginVersion ? h('span', { className: 'cb-version-tag' }, `v${status.pluginVersion}`) : null,
                  h(Hint, { label: t('hintShow') }, t('intro'))),
                h('p', { className: 'cb-subtitle' }, t('subtitle')))),
            h('div', { className: 'cb-header-meta' },
              status?.activeCalls > 0 ? h(Chip, { tone: 'ok', dot: true }, translate(t, 'active', { count: status.activeCalls })) : null,
              props.regionSwitcher ?? null)),
          h('div', {
            role: 'tablist',
            className: 'cb-tabs',
            'aria-label': t('pageSections'),
            onKeyDown: (e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
              const idx = groups.indexOf(activeSection)
              if (idx < 0) return
              e.preventDefault()
              const next = e.key === 'Home'
                ? groups[0]
                : e.key === 'End'
                  ? groups[groups.length - 1]
                  : groups[(idx + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length]
              setActiveSection(next)
              try { tabRefs.current?.[next]?.focus?.() } catch {}
            }
          },
            ...groups.map((group) => {
              const tabDot = group === 'connection' ? (status?.cliCheck?.state === 'available' ? T_OK : 'rgba(127,127,127,.45)')
                : group === 'accounts' && status?.accountError ? T_DANGER
                : group === 'logs' && (status?.logs?.failures ?? 0) > 0 ? T_WARN : null
              const tabBadge = group === 'models' ? `${modelCounts.enabled} / ${modelCounts.total}`
                : group === 'usage' && status?.usage?.calls ? String(status.usage.calls) : null
              return h('button', {
                key: group,
                id: `cb-tab-${region}-${group}`,
                ref: (el) => { if (tabRefs.current) tabRefs.current[group] = el },
                type: 'button',
                role: 'tab',
                className: 'cb-tab',
                'aria-selected': activeSection === group,
                'aria-controls': `cb-panel-${region}-${group}`,
                tabIndex: activeSection === group ? 0 : -1,
                onClick: () => setActiveSection(group)
              },
                h(Icon, { kind: group, size: 15 }),
                t('nav' + group),
                tabDot ? h('span', { style: { width: 6, height: 6, borderRadius: '50%', flex: '0 0 auto', background: tabDot } }) : null,
                tabBadge ? h('span', { className: 'cb-tab-badge' }, tabBadge) : null)
            })),
          h(ConnectionTab, {
            active: activeSection === 'connection', region, t, snapshotReady, readOnly, dirty, busy, rewriteBusy, captureBusy, prefBusy, prefBusyKey,
            checking, netProbeBusy, netProbe, action, draft, status, edit, setDraft, setDirty, clearNotice,
            save, saveRewrite, saveCapture, savePref, setup, checkCli, probeNetwork, copyLogin,
            onRotationChange, guidance
          }),
          h(ModelsTab, {
            active: activeSection === 'models', region, t, catalog: status?.catalog, hiddenList: status?.modelPreferences?.hidden,
            action, dirty, readOnly, snapshotReady, mountedRef, setAction, clearNotice, postAction, refreshModels,
            showOk, showError
          }),
          h(AccountsTab, {
            active: activeSection === 'accounts', region, t, statusUrl, actionUrl, accountsUrl, officialHome,
            accountState: status?.accounts, accountError: status?.accountError, rotation: status?.rotation,
            cliRuntime: status?.cliRuntime, usageSummary: status?.usage, maintenance: status?.maintenance,
            snapshotReady, activeRegion: props.activeRegion, action, dirty, readOnly,
            mountedRef, fetchBounded, applyStatus, setAction, clearNotice, showOk, showError, showInfo,
            guidance, accountAction, revealCliPath, onGoToRewrite
          }),
          h(UsageTab, {
            active: activeSection === 'usage', region, t, usageUrl, usage: status?.usage,
            logsFailures: status?.logs?.failures, activeCalls: status?.activeCalls, models: status?.catalog?.models,
            snapshotReady, activeRegion: props.activeRegion, scheduleTimer, guidance, showOk, showError
          }),
          h(LogsTab, {
            active: activeSection === 'logs', region, t, statusUrl, diagnosticsUrl, logsMeta: status?.logs,
            proxyUrl: status?.proxyUrl, network: status?.network, logLevel: draft.logLevel ?? 'info',
            prefDisabled: busy || prefBusy || !!action || dirty || readOnly, configValue: value, dirty,
            snapshotReady, activeRegion: props.activeRegion, mountedRef, fetchBounded, scheduleTimer,
            applyStatus, savePref, guidance, showOk, showError, clearNotice, onCopyLogOk, onCopyLogFail
          }),
          dirty && !readOnly ? h('div', { className: 'cb-save-bar' },
            h('span', { style: { fontSize: 13, fontWeight: 500, color: T_TEXT, display: 'inline-flex', alignItems: 'center', gap: 8 } },
              h('span', { style: { color: 'var(--cb-brand)', display: 'inline-flex' } }, h(Icon, { kind: 'info', size: 15 })),
              t('saveFirst')),
            h('div', { style: { display: 'flex', gap: 8 } },
              h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-ghost', onClick: () => { setDraft({ ...value }); setDirty(false); clearNotice(); setNetProbe(null) } }, t('discardChanges')),
              h('button', { type: 'button', disabled: busy || !!action, className: 'cb-btn cb-btn-primary', onClick: save }, busy ? t('saving') : t('save')))) : null,
          h('div', {
            role: noticeTone === 'error' ? 'alert' : 'status',
            'aria-live': noticeTone === 'error' ? 'assertive' : 'polite',
            style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 40 }
          },
            notice ? h('div', {
              className: `cb-toast cb-toast-${noticeTone}${dirty && !readOnly ? ' cb-toast-with-bar' : ''}`,
              style: { bottom: dirty && !readOnly ? 76 : 20, pointerEvents: 'auto' }
            },
              h('span', { style: { display: 'inline-flex', marginTop: 2, color: noticeTone === 'error' ? T_DANGER : noticeTone === 'ok' ? T_OK : 'var(--cb-brand)' } },
                h(Icon, { kind: noticeTone === 'error' ? 'alert' : noticeTone === 'ok' ? 'check' : 'info', size: 15 })),
              h('span', { style: { flex: 1, overflowWrap: 'anywhere', whiteSpace: 'pre-line' } }, notice),
              h('button', { type: 'button', className: 'cb-btn cb-btn-ghost cb-btn-sm', 'aria-label': t('closeNotice'), onClick: clearNotice, style: { minHeight: 24, minWidth: 24, padding: '0 6px', fontSize: 15 } }, '×')) : null),
          h('footer', { className: 'cb-footer' },
            h(Notice, null, t('toolNote')),
            status?.timeoutMs ? h('span', { className: 'cb-num', style: { whiteSpace: 'nowrap' } }, translate(t, 'timeoutChip', { seconds: status.timeoutMs / 1000 })) : null)))
    }
