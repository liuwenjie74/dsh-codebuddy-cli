    // 日志与取证页签：独立管理诊断时间轴、原始 JSON 视图与按需展开的反馈打包器
    const LogsTab = React.memo(function LogsTab({
      active, region, t, statusUrl, diagnosticsUrl, logsMeta, proxyUrl, network,
      logLevel, prefDisabled, configValue, dirty, snapshotReady, activeRegion,
      mountedRef, fetchBounded, scheduleTimer, applyStatus, savePref,
      guidance, showOk, showError, clearNotice, onCopyLogOk, onCopyLogFail
    }) {
      const [logBusy, setLogBusy] = React.useState(false)
      const [logReport, setLogReport] = React.useState(null)
      const [logLoadError, setLogLoadError] = React.useState(false)
      const [confirmClear, setConfirmClear] = React.useState(false)
      const [logViewRaw, setLogViewRaw] = React.useState(false)
      const [logCollapsed, setLogCollapsed] = React.useState(false)
      const [feedbackOpen, setFeedbackOpen] = React.useState(false)
      const [logFilterState, setLogFilterState] = React.useState('all')
      const [logFilterQuery, setLogFilterQuery] = React.useState('')
      const [logHideCancelled, setLogHideCancelled] = React.useState(false)
      const logSeq = React.useRef(0)

      React.useEffect(() => {
        if (!snapshotReady || activeRegion === false || !active || logCollapsed) {
          // 切页、切区或折叠中断加载时复位忙态，避免工具栏按钮永久置灰
          setLogBusy(false)
          return
        }
        if (logReport !== null) return
        let cancelled = false
        const seq = ++logSeq.current
        const controller = new AbortController()
        const timeoutId = setTimeout(() => controller.abort(), 15000)
        setLogBusy(true)
        setLogLoadError(false)
        fetch(diagnosticsUrl, { signal: controller.signal, cache: 'no-store' })
          .then((response) => response.ok ? response.json() : Promise.reject(new Error('logs unavailable')))
          .then((result) => { if (!cancelled && mountedRef.current && logSeq.current === seq) { setLogReport(result); setLogLoadError(false); setLogBusy(false) } })
          .catch(() => { if (!cancelled && mountedRef.current && logSeq.current === seq) setLogLoadError(true) })
          .finally(() => { clearTimeout(timeoutId); if (!cancelled && mountedRef.current && logSeq.current === seq) setLogBusy(false) })
        return () => { cancelled = true; clearTimeout(timeoutId); controller.abort() }
      }, [snapshotReady, activeRegion, active, logCollapsed, logReport, diagnosticsUrl])

      const memoLogs = React.useMemo(() => {
        const entries = Array.isArray(logReport?.entries) ? logReport.entries : []
        const q = logFilterQuery.trim().toLowerCase()
        // 统一取消事件判定口径，确保计数、隐藏开关与「失败/取消」分段筛选完全一致
        const isCancelledEntry = (entry) => entry?.controlClass === 'cancelled' || entry?.errorCode === 'ABORTED'
        const cancelledEntryCount = entries.filter(isCancelledEntry).length
        const shownEntries = entries.filter((entry) => {
          if (logHideCancelled && logFilterState !== 'cancelled' && isCancelledEntry(entry)) return false
          if (logFilterState === 'error' && !(entry.state === 'error' && !entry.controlClass && !isCancelledEntry(entry))) return false
          if (logFilterState === 'cancelled' && !isCancelledEntry(entry)) return false
          if (logFilterState === 'offload' && entry.controlClass !== 'image-offload') return false
          if (q) {
            const hay = `${entry.id || ''} ${entry.model || ''} ${entry.errorCode || ''} ${entry.state || ''} ${entry.at ? formatTime(entry.at) : ''}`.toLowerCase()
            if (!hay.includes(q)) return false
          }
          return true
        }).slice().reverse()
        return { entries, cancelledEntryCount, shownEntries }
      }, [logReport?.entries, logFilterQuery, logHideCancelled, logFilterState])

      const logReportJson = React.useMemo(
        () => (logViewRaw && logReport ? JSON.stringify(logReport, null, 2) : ''),
        [logViewRaw, logReport]
      )

      const logRequest = async (name) => {
        const response = await fetchBounded(diagnosticsUrl, name ? {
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
            if (mountedRef.current && logSeq.current === seq) { setLogReport(next); setLogLoadError(false) }
          } else if (name === 'exportLogs' || name === 'exportDetailedLogs') {
            const report = await logRequest(name)
            if (!mountedRef.current) return
            const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' }))
            const anchor = document.createElement('a')
            anchor.href = url
            anchor.download = `dsh-codebuddy-${region}-${name === 'exportLogs' ? 'basic' : 'detailed'}-${Date.now()}.json`
            document.body.appendChild(anchor); anchor.click(); anchor.remove()
            scheduleTimer(() => URL.revokeObjectURL(url), 5000)
            showOk(t('logsExported'))
          } else {
            const result = await logRequest(name)
            if (!isStatus(result)) throw new Error('invalid status')
            if (!mountedRef.current) return
            applyStatus(result)
            if (name === 'clearLogs') {
              // 清空后置为空条目报告而非 null，避免 useEffect 立即多发一次 GET 并闪烁骨架屏
              setLogReport((prev) => (prev && typeof prev === 'object' ? { ...prev, entries: [] } : { entries: [] }))
              setConfirmClear(false)
            }
          }
        } catch {
          if (mountedRef.current && logSeq.current === seq) {
            // 仅刷新/重试尚无报告的 view 失败时恢复错误态，避免退化为无重试入口的假空态
            if (name === 'view' && !logReport) setLogLoadError(true)
            showError(t('logsFailed'))
          }
        } finally {
          if (mountedRef.current && logSeq.current === seq) setLogBusy(false)
        }
      }

      const captureArmed = logsMeta?.captureArmed === true
      const entries = memoLogs.entries
      const cancelledEntryCount = memoLogs.cancelledEntryCount
      const shownEntries = memoLogs.shownEntries

      return h('div', { role: 'tabpanel', id: `cb-panel-${region}-logs`, 'aria-labelledby': `cb-tab-${region}-logs`, hidden: !active, style: { display: active ? 'grid' : 'none', gap: 16, minWidth: 0 } },
        h('section', { className: 'cb-section' },
          h(SectionHeading, {
            kind: 'diagnostics',
            hint: h(Hint, { label: t('hintShow') }, t('logsNote')),
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              h(Chip, { tone: 'plain' }, t('logsBadgeLocalOnly')),
              h(Chip, { tone: 'plain' }, t('logsBadgeNoBodies')))
          }, t('logsTitle')),
          h('div', { className: 'cb-metric-strip' },
            ...[['metricEntries', logsMeta?.entries ?? 0], ['metricFailures', logsMeta?.failures ?? 0], ['metricSamples', logsMeta?.samples ?? 0], ['metricSamplesRedacted', logsMeta?.requestSamples ?? 0]].map(([key, val]) =>
              h('div', { key, className: 'cb-metric-item' },
                h('span', { className: 'cb-metric-label' }, t(key)),
                h('strong', { className: 'cb-metric-value' }, String(val))))),
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', { style: { fontSize: 12.5, fontWeight: 600, color: T_TEXT } }, t('logLevel')),
              h(Segmented, {
                ariaLabel: t('logLevel'),
                disabled: prefDisabled,
                value: logLevel,
                onChange: (level) => savePref('logLevel', level),
                options: ['error', 'info', 'debug'].map((level) => ({ value: level, label: t('logLevel' + level[0].toUpperCase() + level.slice(1)) }))
              }),
              h(Hint, { label: t('hintShow') }, t('logLevelNote'))),
            h('span', { style: { fontSize: 12, color: T_MUTED, display: 'inline-flex', alignItems: 'center', gap: 6 } },
              translate(t, 'networkFacts', { proxy: proxyUrl || network?.proxy || t('notConfigured'), ca: network?.caFile ? redactUserPath(network.caFile) : t('notConfigured'), node: network?.nodeMajor ?? '?' }),
              h(Hint, { label: t('hintShow') }, t('networkHint')))),
          h('div', { className: 'cb-log-toolbar', style: { paddingTop: 6, borderTop: '1px solid var(--cb-border-subtle)' } },
            h('div', { className: 'cb-log-group' },
              logReport ? h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-primary cb-btn-sm', onClick: () => logAction('view') }, t('logsRefreshBtn')) : null,
              h('button', { type: 'button', disabled: logBusy, className: logReport ? 'cb-btn cb-btn-sm' : 'cb-btn cb-btn-primary cb-btn-sm', onClick: () => { if (logReport) { logSeq.current += 1; setLogCollapsed(true); setLogReport(null); setLogLoadError(false); setLogBusy(false) } else if (!logCollapsed) { void logAction('view') } else { logSeq.current += 1; setLogLoadError(false); setLogCollapsed(false) } } }, logReport ? t('hideLogs') : t('viewLogs')),
              h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-sm', style: captureArmed ? { borderColor: T_WARN, color: T_WARN } : undefined, onClick: () => logAction(captureArmed ? 'cancelCapture' : 'armCapture') }, t(captureArmed ? 'cancelCapture' : 'armCapture'))),
            h('div', { className: 'cb-log-group' },
              h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-sm', onClick: () => logAction('exportLogs') }, t('exportLogs')),
              h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-sm', onClick: () => logAction('exportDetailedLogs') }, t('exportDetailed')),
              confirmClear
                ? h(React.Fragment, null,
                    h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-danger cb-btn-sm', onClick: () => logAction('clearLogs') }, t('confirmClear')),
                    h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-ghost cb-btn-sm', onClick: () => setConfirmClear(false) }, t('cancelClear')))
                : h('button', { type: 'button', disabled: logBusy, className: 'cb-btn cb-btn-danger-ghost cb-btn-sm', onClick: () => setConfirmClear(true) }, t('clearLogs'))))),
        h('section', { className: 'cb-section' },
          h(SectionHeading, {
            kind: 'logs',
            actions: h(Chip, { tone: 'plain' }, translate(t, 'logsRecentCount', { count: entries.length }))
          }, t('logConsoleTitle')),
          logReport ? h('div', { style: { display: 'grid', gap: 10 } },
            h('div', { className: 'cb-toolbar-row' },
              h('div', { className: 'cb-log-group' },
                h(Segmented, {
                  ariaLabel: t('logsFilterAria'),
                  value: logFilterState,
                  onChange: setLogFilterState,
                  options: [['all', t('logsFilterAll')], ['error', t('logsFilterError')], ['cancelled', t('logsFilterCancelled')], ['offload', t('logsFilterOffload')]].map(([value, label]) => ({ value, label }))
                }),
                h('button', { type: 'button', 'aria-pressed': logHideCancelled, onClick: () => setLogHideCancelled((v) => !v), className: 'cb-btn cb-btn-sm', style: logHideCancelled ? { borderColor: 'var(--cb-brand)', color: 'var(--cb-brand)', background: 'var(--cb-brand-soft)' } : undefined }, translate(t, logHideCancelled ? 'logsCancelledHidden' : 'logsHideCancelled', { count: cancelledEntryCount })),
                h('input', { type: 'search', className: 'cb-input', 'aria-label': t('logsFilterPlaceholder'), value: logFilterQuery, onChange: (e) => setLogFilterQuery(e.target.value), placeholder: t('logsFilterPlaceholder'), style: { width: 210, minHeight: 26, fontSize: 12 } })),
              h('div', { className: 'cb-log-group' },
                h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => setLogViewRaw((v) => !v) }, t(logViewRaw ? 'logsTimelineView' : 'logsRawJsonView')),
                h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: async () => { try { await copyText(logReportJson || JSON.stringify(logReport, null, 2)); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('logsCopyJson')))),
            logViewRaw
              ? h('pre', { className: 'cb-input cb-mono', style: { margin: 0, padding: '10px 12px', maxHeight: 380, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 } }, logReportJson)
              : (shownEntries.length
                ? h('div', { className: 'cb-log-list', style: { maxHeight: 440, overflowY: 'auto' } },
                    ...shownEntries.slice(0, 80).map((entry, idx) => h(LogTimelineEntry, {
                      key: entry.id || idx, entry, t, formatTime, guidance,
                      onCopyNotice: onCopyLogOk,
                      onCopyFail: onCopyLogFail
                    })),
                    shownEntries.length > 80 ? h('div', { style: { fontSize: 12, color: T_MUTED, textAlign: 'center', padding: '8px 0', borderTop: '1px solid var(--cb-border-subtle)' } }, translate(t, 'logsTruncatedNote', { shown: 80, total: shownEntries.length })) : null)
                : h(EmptyState, {
                    icon: 'logs',
                    title: entries.length === 0 ? t('logConsoleEmpty') : t('noMatchingLogs'),
                    actionLabel: entries.length > 0 && (logFilterState !== 'all' || logFilterQuery || logHideCancelled) ? t('resetFilters') : '',
                    onAction: () => { setLogFilterState('all'); setLogFilterQuery(''); setLogHideCancelled(false) }
                  })))
            : (logBusy
              ? h('div', { role: 'status', 'aria-label': t('logLoadingLabel'), style: { display: 'grid', gap: 8 } },
                  h(Skeleton, { height: 38 }),
                  h(Skeleton, { height: 38 }),
                  h(Skeleton, { height: 38 }))
              : logLoadError
                ? h('div', { role: 'alert' }, h(EmptyState, {
                    icon: 'alert',
                    title: t('logsLoadFailed'),
                    actionLabel: t('logsRefreshBtn'),
                    onAction: () => { setLogLoadError(false); void logAction('view') }
                  }))
                : h(EmptyState, { icon: 'logs', title: t('logConsoleEmpty') }))),
        h('section', { className: 'cb-section' },
          h(SectionHeading, {
            kind: 'feedback',
            hint: h(Hint, { label: t('hintShow') }, t('feedbackIntro')),
            actions: h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: () => setFeedbackOpen((v) => !v) }, t(feedbackOpen ? 'hideFeedbackTool' : 'openFeedbackTool'))
          }, t('feedbackTitle')),
          feedbackOpen
            ? h(IssueFeedback, { t, region, statusUrl, diagnosticsUrl, config: configValue, dirty, active: active && activeRegion !== false, embedded: true })
            : null))
    })
