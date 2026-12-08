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
      const [notice, setNotice] = React.useState('')
      const [noticeTone, setNoticeTone] = React.useState('info')
      const [noticeSeq, setNoticeSeq] = React.useState(0)
      const [status, setStatus] = React.useState()
      const [checking, setChecking] = React.useState(false)
      const [netProbeBusy, setNetProbeBusy] = React.useState(false)
      const [netProbe, setNetProbe] = React.useState(null)
      const [action, setAction] = React.useState('')
      const [activeSection, setActiveSection] = React.useState('connection')

      const lastStatusJsonRef = React.useRef('')
      const mountedRef = React.useRef(true)
      const abortControllersRef = React.useRef(null)
      if (!abortControllersRef.current) abortControllersRef.current = new Set()
      const timersRef = React.useRef(null)
      if (!timersRef.current) timersRef.current = new Set()
      const actionRef = React.useRef(action)
      actionRef.current = action
      const triggerPollRef = React.useRef(null)
      const tabRefs = React.useRef({})

      const showOk = React.useCallback((msg) => { setNoticeTone('ok'); setNotice(msg); setNoticeSeq((n) => n + 1) }, [])
      const showError = React.useCallback((msg) => { setNoticeTone('error'); setNotice(msg); setNoticeSeq((n) => n + 1) }, [])
      const showInfo = React.useCallback((msg) => { setNoticeTone('info'); setNotice(msg); setNoticeSeq((n) => n + 1) }, [])
      const clearNotice = React.useCallback(() => { setNoticeTone('info'); setNotice('') }, [])

      // 对 /status 轮询与操作回包做摘要去重，内容未变时跳过 setStatus 避免无意义重绘
      const applyStatus = React.useCallback((next) => {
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
          fetch(statusUrl, { ...(reqController ? { signal: reqController.signal } : {}), cache: 'no-store' })
            .then((response) => response.ok ? response.json() : Promise.reject(new Error('status unavailable')))
            .then((result) => {
              if (!disposed && mountedRef.current && statusSeqRef.current === seq && isStatus(result)) applyStatus(result)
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
        try { await navigator.clipboard.writeText(status?.loginCommand || ''); showOk(t('copiedLoginCommand')) }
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

      return h('div', { className: 'cb-ui', style: { height: '100%', boxSizing: 'border-box', overflowY: 'auto', padding: 'var(--dsh-frame-top-clearance, 20px) clamp(16px, 3vw, 40px) 32px', color: 'var(--dsw-alias-label-primary, inherit)' } },
        h('div', { style: { display: 'grid', gap: 18, maxWidth: 1120, margin: '0 auto', minWidth: 0 } },
          h('header', { style: { display: 'grid', gap: 8 } },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' } },
              h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 } },
                h('div', { style: { width: 32, height: 32, borderRadius: 6, flex: '0 0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 700, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', letterSpacing: '.02em', color: T_TEXT, background: T_SUBTLE, border: `1px solid ${T_LINE_STRONG}` } }, 'CB'),
                h('div', { style: { display: 'grid', gap: 2, minWidth: 0 } },
                  h('div', { style: { ...rowStyle, gap: 7 } },
                    h('h1', { style: { margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-.02em' } }, t('sidebarEntry')),
                    h(Hint, { label: t('hintShow') }, t('intro'))),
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
            },
            style: { display: 'flex', gap: 2, margin: '2px 0 0', borderBottom: `1px solid ${T_LINE}`, overflowX: 'auto' }
          },
            ...groups.map((group) => {
              const tabDot = group === 'connection' ? (status?.cliCheck?.state === 'available' ? T_OK : 'rgba(127,127,127,.45)')
                : group === 'accounts' && status?.accountError ? T_DANGER
                : group === 'logs' && (status?.logs?.failures ?? 0) > 0 ? T_WARN : null
              const tabBadge = group === 'models' ? `${modelCounts.enabled} / ${modelCounts.total}`
                : group === 'usage' && status?.usage?.calls ? String(status.usage.calls) : null
              return h('button', {
                key: group,
                ref: (el) => { if (tabRefs.current) tabRefs.current[group] = el },
                type: 'button',
                role: 'tab',
                'aria-selected': activeSection === group,
                tabIndex: activeSection === group ? 0 : -1,
                onClick: () => setActiveSection(group),
                style: { border: 0, background: 'transparent', padding: '10px 14px', font: 'inherit', fontSize: 13.5, color: activeSection === group ? T_BRAND : T_MUTED, cursor: 'pointer', borderBottom: `2px solid ${activeSection === group ? T_BRAND : 'transparent'}`, marginBottom: -1, whiteSpace: 'nowrap', display: 'flex', alignItems: 'center', gap: 6, fontWeight: activeSection === group ? 600 : 400 }
              },
                h(Icon, { kind: group, size: 15 }),
                t('nav' + group),
                tabDot ? h('span', { style: { width: 6, height: 6, borderRadius: '50%', flex: '0 0 auto', background: tabDot } }) : null,
                tabBadge ? h('span', { style: { fontSize: 11, padding: '0 6px', borderRadius: 999, background: T_SOFT, color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, tabBadge) : null)
            })),
          h(ConnectionTab, {
            active: activeSection === 'connection', region, t, snapshotReady, readOnly, dirty, busy, rewriteBusy, captureBusy, prefBusy, prefBusyKey,
            checking, netProbeBusy, netProbe, action, draft, status, edit, setDraft, setDirty, clearNotice,
            save, saveRewrite, saveCapture, savePref, setup, checkCli, probeNetwork, copyLogin,
            onRotationChange, guidance
          }),
          h(ModelsTab, {
            active: activeSection === 'models', t, catalog: status?.catalog, hiddenList: status?.modelPreferences?.hidden,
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
          dirty && !readOnly ? h('div', { style: { position: 'sticky', bottom: 12, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', padding: '9px 14px', borderRadius: 8, border: `1px solid ${T_BRAND}`, background: 'var(--dsw-alias-background-primary, Canvas)', boxShadow: '0 6px 20px rgba(0,0,0,.16)' } },
            h('span', { style: { fontSize: 13, fontWeight: 500, color: T_TEXT } }, t('saveFirst')),
            h('div', { style: { display: 'flex', gap: 8 } },
              h('button', { type: 'button', disabled: busy, style: buttonStyle, onClick: () => { setDraft({ ...value }); setDirty(false); clearNotice(); setNetProbe(null) } }, t('discardChanges')),
              h('button', { type: 'button', disabled: busy || !!action, style: primaryButtonStyle, onClick: save }, busy ? t('saving') : t('save')))) : null,
          notice ? h('div', { role: noticeTone === 'error' ? 'alert' : 'status', 'aria-live': noticeTone === 'error' ? 'assertive' : 'polite', style: { position: 'fixed', right: 20, bottom: dirty && !readOnly ? 76 : 20, zIndex: 40, maxWidth: 'min(460px, calc(100vw - 40px))', maxHeight: 280, overflowY: 'auto', display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 13px', borderRadius: 8, border: `1px solid ${noticeTone === 'error' ? 'rgba(220,38,38,.45)' : noticeTone === 'ok' ? 'rgba(22,163,74,.40)' : T_LINE_STRONG}`, background: 'var(--dsw-alias-background-primary, Canvas)', color: T_TEXT, boxShadow: '0 8px 24px rgba(0,0,0,.20)', fontSize: 12.5, lineHeight: 1.5, transition: 'bottom .15s ease-out' } },
            h('span', { style: { flex: 1, overflowWrap: 'anywhere', whiteSpace: 'pre-line' } }, notice),
            h('button', { type: 'button', 'aria-label': t('closeNotice'), onClick: clearNotice, style: { border: 0, background: 'transparent', color: T_MUTED, cursor: 'pointer', fontSize: 14, padding: '0 4px', lineHeight: 1.2 } }, '×')) : null,
          h('footer', { style: { paddingTop: 10, borderTop: `1px solid ${T_LINE}`, fontSize: 11.5, color: T_MUTED } }, h(Notice, null, t('toolNote')))))
    }
