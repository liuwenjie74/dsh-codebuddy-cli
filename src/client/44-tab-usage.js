    // 用量统计格式化工具：提取至模块级纯函数，避免组件重渲染重复闭包分配
    function formatDiagHelpers(t, region) {
      const sizeValue = (v) => Number.isSafeInteger(v) && v >= 0 ? v : t('sizeUnknown')
      const budgetNote = (details) => ['envelope', 'cli-input'].includes(details?.requestLimitStage) ? translate(t, 'budgetDetail', {
        stage: t(details.requestLimitStage === 'envelope' ? 'budgetEnvelope' : 'budgetInput'),
        actual: sizeValue(details.requestBytes),
        limit: sizeValue(details.requestLimitBytes)
      }) : null
      const streamNote = (details) => translate(t, 'streamDetail', {
        reason: details.streamReason ?? t('unknown'), phase: details.streamPhase ?? t('unknown'), index: details.frameIndex ?? t('unknown'),
        total: details.totalFrames ?? t('unknown'), bytes: details.frameBytes ?? t('unknown'), init: details.initCount ?? t('unknown'),
        final: details.finalResultCount ?? t('unknown'), last: details.lastFrameClass ?? t('unknown'), origin: details.terminationInitiator ?? t('unknown'),
        closed: details.closeObserved ?? t('unknown'), deadline: details.deadlineReached ?? t('unknown')
      })
      const nativeNote = (details) => translate(t, 'nativeDetail', {
        present: details.hasStructuredOutput ?? t('unknown'),
        type: details.structuredOutputType ?? t('unknown'),
        valid: details.resultTypeValid ?? t('unknown'),
        subtype: details.finalSubtypeClass ?? t('unknown')
      })
      const domesticResponseNote = (details) => {
        const reasons = { valid: 'parseValid', 'plain-text-fallback': 'parsePlainText', 'empty-result': 'parseEmpty', 'empty-content': 'parseEmpty', 'possibly-truncated-json': 'parseIncomplete', 'invalid-json': 'parseSyntax', 'ambiguous-json': 'parseAmbiguous', 'invalid-envelope': 'parseEnvelope', 'invalid-text-field': 'parseText', 'invalid-tool-calls-field': 'parseCalls', 'unknown-tool': 'parseUnknownTool', 'invalid-tool-arguments': 'parseArguments', 'invalid-tool-arguments-json': 'parseArguments' }
        return translate(t, 'responseDetail', {
          reason: reasons[details.reason] ? t(reasons[details.reason]) : details.reason,
          type: details.inputType, bytes: details.bytes ?? t('unknown'),
          normalized: details.normalizations?.length ? details.normalizations.join(', ') : t('noNormalization')
        })
      }
      // @intl-lookup-start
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
      // @intl-lookup-end
      return {
        sizeValue,
        budgetNote,
        nativeNote,
        responseNote: (details) => region === 'intl' ? intlResponseNote(details) : domesticResponseNote(details),
        regionProcessNote: (details) => region === 'intl' ? intlProcessNote(details) : streamNote(details)
      }
    }

    // 用量看板页签：独立管理查询区间、图表维度与按需拉取，与设置输入等操作零耦合
    const UsageTab = React.memo(function UsageTab({
      active, region, t, usageUrl, usage, logsFailures, activeCalls, models,
      snapshotReady, activeRegion, scheduleTimer, guidance, showOk, showError
    }) {
      const localDateStr = (offsetDays = 0) => {
        const d = new Date(Date.now() + offsetDays * 86400000)
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
      }
      const [usageChartMode, setUsageChartMode] = React.useState('tokens')
      const [usageRange, setUsageRange] = React.useState('today')
      const [usageFrom, setUsageFrom] = React.useState(() => localDateStr(-6))
      const [usageTo, setUsageTo] = React.useState(() => localDateStr(0))
      const [usageModel, setUsageModel] = React.useState('')
      const [usageQuery, setUsageQuery] = React.useState(null)
      const [usageError, setUsageError] = React.useState(false)
      const [usageLoading, setUsageLoading] = React.useState(false)
      const [usageRefreshSeq, setUsageRefreshSeq] = React.useState(0)
      const [hoverBucketIdx, setHoverBucketIdx] = React.useState(-1)
      const todayDate = localDateStr(0)
      const effectiveTo = usageFrom && usageTo && usageFrom > usageTo ? usageFrom : usageTo
      const isStaticHistoryRange = usageRange === 'custom' && Boolean(effectiveTo) && effectiveTo < todayDate
      const liveUsageCalls = isStaticHistoryRange ? null : usage?.calls

      React.useEffect(() => {
        setHoverBucketIdx(-1)
      }, [usageRange, usageFrom, usageTo, usageModel, usageQuery?.buckets])

      React.useEffect(() => {
        if (!snapshotReady || activeRegion === false || !active) return
        let cancelled = false
        const controller = new AbortController()
        let timedOut = false
        const timeoutId = setTimeout(() => { timedOut = true; controller.abort() }, 15000)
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
          .catch((err) => { if (!cancelled && (timedOut || err?.name !== 'AbortError')) setUsageError(true) })
          .finally(() => { clearTimeout(timeoutId); if (!cancelled) setUsageLoading(false) })
        return () => { cancelled = true; clearTimeout(timeoutId); controller.abort() }
      }, [snapshotReady, activeRegion, active, usageUrl, usageRange, usageFrom, usageTo, usageModel, usageRefreshSeq, liveUsageCalls])

      const bucketVal = React.useCallback((b) => (
        usageChartMode === 'calls' ? (Number(b.calls) || 0) : usageChartMode === 'duration' ? (Number(b.avgDurationMs) || 0) : ((Number(b.inputTokens) || 0) + (Number(b.outputTokens) || 0))
      ), [usageChartMode])

      const usageDerived = React.useMemo(() => {
        const u = usage ?? {}
        const q = usageQuery
        const modelList = Array.isArray(models) ? models : []
        const totals = q?.totals ?? {
          calls: u.calls ?? 0,
          okCalls: Math.max(0, (u.calls ?? 0) - (logsFailures ?? 0)),
          errorCalls: logsFailures ?? 0,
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
        // 当 cacheReadTokens > inputTokens 时堆叠条总宽取 max(input, cache) + output，防止 SVG 条段溢出 100% 被截断
        const maxModelTok = Math.max(1, ...perModel.map((r) => Math.max(Number(r.inputTokens) || 0, Number(r.cacheReadTokens) || 0) + (Number(r.outputTokens) || 0)))
        const buckets = Array.isArray(q?.buckets) ? q.buckets : []
        const recent = Array.isArray(q?.recentCalls) ? q.recentCalls : (Array.isArray(u.recentCalls) ? u.recentCalls : [])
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
        const failTotal = q ? (totals.errorCalls ?? 0) : (logsFailures ?? 0)
        const modelOptions = (() => {
          const seen = new Set()
          const list = []
          for (const m of (q?.availableModels ?? [])) { if (m && !seen.has(m)) { seen.add(m); list.push(m) } }
          for (const m of modelList) { if (m?.id && !seen.has(m.id)) { seen.add(m.id); list.push(m.id) } }
          if (usageModel && !seen.has(usageModel)) list.unshift(usageModel)
          return list
        })()
        return { totals, inTok, cacheTok, outTok, hitRatio, perModel, maxModelTok, buckets, recent, maxBucketVal, failRows, maxFail, failTotal, modelOptions }
      }, [usage, logsFailures, usageQuery, bucketVal, models, usageModel])

      const diagFmt = React.useMemo(() => formatDiagHelpers(t, region), [t, region])
      const { sizeValue, budgetNote, nativeNote, responseNote, regionProcessNote } = diagFmt

      const exportCallsCsv = () => {
        try {
          const header = ['at', 'model', 'state', 'durationMs', 'inputTokens', 'outputTokens', 'toolCalls', 'errorCode']
          const rows = (usageQuery?.recentCalls ?? usage?.recentCalls ?? []).map((call) => {
            const ts = Number(call?.at)
            const iso = Number.isFinite(ts) ? new Date(ts).toISOString() : ''
            return [
              iso, call.model ?? '', call.state ?? '',
              call.durationMs ?? '', call.inputTokens ?? 0, call.outputTokens ?? 0, call.toolCalls ?? 0, call.errorCode ?? ''
            ]
          })
          const safeCsvCell = (cell) => {
            const raw = String(cell ?? '')
            return /^(?:[\r\n]+|[\t\f\v ]*[=+\-@])/u.test(raw) ? `'${raw}` : raw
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

      const u = usage ?? {}
      const q = usageQuery
      const lastCall = u.lastCall
      const modelList = Array.isArray(models) ? models : []
      const fmtNum = (n) => {
        const v = Number(n) || 0
        if (v >= 1e6) return (v / 1e6).toFixed(2) + 'M'
        if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K'
        return String(v)
      }
      const { totals, inTok, cacheTok, outTok, hitRatio, perModel, maxModelTok, buckets, recent, maxBucketVal, failRows, maxFail, failTotal, modelOptions } = usageDerived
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

      const hoveredBucket = hoverBucketIdx >= 0 && hoverBucketIdx < buckets.length ? buckets[hoverBucketIdx] : null
      const ringSize = 68
      const ringRadius = 26
      const ringCirc = 2 * Math.PI * ringRadius

      return h('div', { role: 'tabpanel', id: `cb-panel-${region}-usage`, 'aria-labelledby': `cb-tab-${region}-usage`, hidden: !active, style: { display: active ? 'grid' : 'none', gap: 16, minWidth: 0 } },
        h('div', { style: { display: 'grid', gap: 8 } },
          h('div', { className: 'cb-usage-bar' },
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
                className: 'cb-select',
                'aria-label': t('usageFilterModelAria'),
                value: usageModel,
                onChange: (e) => setUsageModel(e.target.value),
                style: { width: 'auto', minWidth: 164, maxWidth: 260, minHeight: 28, fontSize: 12.5 }
              },
                h('option', { value: '' }, t('usageAllModels')),
                ...modelOptions.map((m) => h('option', { key: m, value: m }, m))),
              h('button', {
                type: 'button',
                disabled: usageLoading,
                onClick: () => setUsageRefreshSeq((n) => n + 1),
                className: 'cb-btn cb-btn-sm'
              }, usageLoading ? t('usageLoading') : t('usageRefresh')))),
          usageRange === 'custom' ? h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: T_MUTED } },
            h('span', null, t('usageDateRange')),
            h('input', { type: 'date', className: 'cb-input', 'aria-label': t('usageStartDateAria'), value: usageFrom, max: usageTo || undefined, onChange: (e) => setUsageFrom(e.target.value), style: { width: 'auto', minHeight: 28, fontSize: 12.5 } }),
            h('span', null, t('usageTo')),
            h('input', { type: 'date', className: 'cb-input', 'aria-label': t('usageEndDateAria'), value: usageTo, min: usageFrom || undefined, onChange: (e) => setUsageTo(e.target.value), style: { width: 'auto', minHeight: 28, fontSize: 12.5 } })) : null,
          usageError ? h('div', { role: 'alert', style: { fontSize: 12, color: T_DANGER } }, t('usageQueryFailed')) : null),
        h('section', { className: 'cb-section', style: { opacity: usageLoading ? .6 : 1, transition: 'opacity .15s ease' } },
          h(SectionHeading, { kind: 'usage', hint: h(Hint, { label: t('hintShow') }, t('usageNote')), actions: failTotal > 0 ? h(Chip, { tone: 'warn', dot: true }, `${t('statFailures')} ${failTotal}`) : null }, t('usageOverview')),
          h('div', { className: 'cb-metric-strip' },
            ...[
              ['calls', t('usageCallsInRange'), totals.calls ?? 0],
              ['okCalls', t('usageSucceededCalls'), totals.okCalls ?? Math.max(0, (totals.calls ?? 0) - (totals.errorCalls ?? failTotal))],
              ['usageInput', t('usageInput'), fmtNum(inTok)],
              ['usageCache', t('usageCache'), fmtNum(cacheTok)],
              ['usageOutput', t('usageOutput'), fmtNum(outTok)]
            ].map(([key, labelText, val]) =>
              h('div', { key, className: 'cb-metric-item' },
                h('div', { className: 'cb-metric-label' }, labelText),
                h('div', { className: 'cb-metric-value' }, String(val))))),
          h('div', { style: { fontSize: 11.5, color: T_MUTED, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', null, translate(t, 'usageTotals', { calls: totals.calls ?? 0, input: inTok, output: outTok, read: cacheTok })),
            activeCalls > 0 ? h(Chip, { tone: 'ok', dot: true }, translate(t, 'active', { count: activeCalls })) : null,
            u.modelFallback ? h(Chip, { tone: 'warn' }, translate(t, 'modelFallbackNotice', { requested: u.modelFallback.requested, used: u.modelFallback.used })) : null),
          region === 'intl' && usage ? h('div', { style: { fontSize: 11.5, color: T_MUTED } }, translate(t, 'outcomeTotals', { cancelled: u.cancelledRequests ?? 0, offloads: u.imageOffloadRequests ?? 0, images: u.offloadImagesRequested ?? 0, history: u.historyOffloadedImages ?? 0 })) : null),
        h('div', { className: 'cb-split-asymmetric' },
          h('div', { style: { display: 'grid', gap: 16, minWidth: 0 } },
            buckets.length ? h('section', { className: 'cb-section' },
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, q?.bucketUnit === 'hour' ? t('usageTrendHourly') : t('usageTrendDaily')),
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
              h('div', { className: 'cb-chart-wrap', onMouseLeave: () => setHoverBucketIdx(-1) },
                hoveredBucket ? h('div', { className: 'cb-chart-tip', role: 'status' },
                  translate(t, 'usageBucketTooltip', {
                    key: hoveredBucket.key, calls: hoveredBucket.calls, errors: hoveredBucket.errorCalls,
                    input: hoveredBucket.inputTokens, output: hoveredBucket.outputTokens, avg: hoveredBucket.avgDurationMs
                  })) : null,
                (() => {
                  const vbW = 560, vbH = 148, padL = 42, padR = 8, padT = 14, padB = 22
                  const plotW = vbW - padL - padR
                  const plotH = vbH - padT - padB
                  const n = buckets.length
                  const slotW = plotW / Math.max(1, n)
                  const barW = Math.max(3, Math.min(28, slotW * 0.66))
                  const yLabels = [
                    [padT + 3, fmtNum(maxBucketVal)],
                    [padT + plotH / 2 + 3, fmtNum(Math.round(maxBucketVal / 2))],
                    [padT + plotH + 3, '0']
                  ]
                  const xTicks = n <= 1 ? [0] : n === 2 ? [0, 1] : [0, Math.floor((n - 1) / 2), n - 1]
                  return h('svg', { role: 'group', 'aria-label': q?.bucketUnit === 'hour' ? t('usageTrendHourly') : t('usageTrendDaily'), viewBox: `0 0 ${vbW} ${vbH}`, width: '100%', height: 152, style: { display: 'block', overflow: 'visible' } },
                    ...[0, 0.5, 1].map((frac, gi) => h('line', {
                      key: 'g' + gi,
                      x1: padL, x2: vbW - padR,
                      y1: padT + plotH * frac, y2: padT + plotH * frac,
                      stroke: 'var(--cb-border)',
                      strokeDasharray: frac === 1 ? undefined : '3 3',
                      strokeWidth: 1
                    })),
                    ...yLabels.map(([y, txt], yi) => h('text', {
                      key: 'yl' + yi, x: padL - 6, y,
                      textAnchor: 'end', fontSize: 10, fill: 'var(--cb-muted)',
                      style: { fontVariantNumeric: 'tabular-nums' }
                    }, txt)),
                    ...buckets.map((b, idx) => {
                      const val = bucketVal(b)
                      const hPx = val > 0 ? Math.max(4, Math.round((val / maxBucketVal) * plotH)) : 2
                      const x = padL + idx * slotW + (slotW - barW) / 2
                      const y = padT + plotH - hPx
                      const fill = val === 0 ? 'var(--cb-border-strong)' : (b.errorCalls > 0 && b.errorCalls >= b.calls ? T_DANGER : 'var(--cb-accent)')
                      const tip = translate(t, 'usageBucketTooltip', {
                        key: b.key, calls: b.calls, errors: b.errorCalls,
                        input: b.inputTokens, output: b.outputTokens, avg: b.avgDurationMs
                      })
                      return h('rect', {
                        key: b.key || idx,
                        className: 'cb-chart-bar',
                        role: 'button',
                        'aria-label': tip,
                        x, y, width: barW, height: hPx, rx: val > 0 ? 3 : 1,
                        fill,
                        opacity: hoverBucketIdx === idx ? 1 : (val > 0 ? .84 : .32),
                        tabIndex: 0,
                        onMouseEnter: () => setHoverBucketIdx(idx),
                        onFocus: () => setHoverBucketIdx(idx),
                        onBlur: () => setHoverBucketIdx(-1),
                        onKeyDown: (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            setHoverBucketIdx((cur) => (cur === idx ? -1 : idx))
                          } else if (e.key === 'Escape') {
                            setHoverBucketIdx(-1)
                          }
                        }
                      }, h('title', null, tip))
                    }),
                    ...xTicks.map((ti) => h('text', {
                      key: 'xl' + ti,
                      x: padL + ti * slotW + slotW / 2,
                      y: vbH - 4,
                      textAnchor: ti === 0 ? 'start' : ti === n - 1 ? 'end' : 'middle',
                      fontSize: 10, fill: 'var(--cb-muted)'
                    }, buckets[ti]?.label || '')))
                })()),
              h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap', gap: 8 } },
                h('span', null, `${buckets[0]?.label || ''} → ${buckets[buckets.length - 1]?.label || ''}`),
                h('span', null, usageChartMode === 'tokens'
                  ? translate(t, 'usagePeakTokens', { val: fmtNum(maxBucketVal) })
                  : usageChartMode === 'calls'
                    ? translate(t, 'usagePeakCalls', { val: maxBucketVal })
                    : translate(t, 'usagePeakDuration', { val: maxBucketVal })))) : null,
            h('section', { className: 'cb-section' },
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageBreakdownTitle')),
                h('div', { style: { display: 'flex', gap: 12, fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap' } },
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: 'var(--cb-accent)', display: 'inline-block' } }), t('usageLegendUncached')),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: '#0d9488', display: 'inline-block' } }), t('usageLegendCache')),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 5 } }, h('i', { style: { width: 8, height: 8, borderRadius: 2, background: '#94a3b8', display: 'inline-block' } }), t('usageLegendOutput')))),
              perModel.length ? h('div', { className: 'cb-model-usage-list' },
                ...perModel.map((row) => {
                  const found = modelList.find((item) => item.id === row.model)
                  const cache = Number(row.cacheReadTokens) || 0
                  const uncached = Math.max(0, (Number(row.inputTokens) || 0) - cache)
                  const out = Number(row.outputTokens) || 0
                  const tot = uncached + cache + out
                  const wUncached = (uncached / maxModelTok) * 100
                  const wCache = (cache / maxModelTok) * 100
                  const wOut = (out / maxModelTok) * 100
                  return h('div', { key: row.model, className: 'cb-model-usage-row' },
                    h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12 } },
                      h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 } },
                        h('code', { className: 'cb-mono', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: T_TEXT, fontWeight: 600 } }, row.model),
                        found && typeof found.multiplier === 'number' ? h(Chip, { tone: found.multiplier >= 2 ? 'warn' : 'plain' }, `×${found.multiplier}`) : null),
                      h('span', { className: 'cb-num', style: { color: T_MUTED, whiteSpace: 'nowrap', fontSize: 11.5 } },
                        `${row.calls ?? 0} ${t('usageCallsUnit')} · ${fmtNum(row.inputTokens ?? 0)} / ${fmtNum(cache)} / ${fmtNum(out)} (${fmtNum(tot)})`)),
                    h('svg', { role: 'img', 'aria-label': translate(t, 'usageModelBarTitle', { model: row.model, uncached, cache, out }), width: '100%', height: 7, viewBox: '0 0 100 7', preserveAspectRatio: 'none', style: { display: 'block', borderRadius: 4, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                      h('title', null, translate(t, 'usageModelBarTitle', { model: row.model, uncached, cache, out })),
                      wUncached > 0 ? h('rect', { x: 0, y: 0, width: wUncached, height: 7, fill: 'var(--cb-accent)' }) : null,
                      wCache > 0 ? h('rect', { x: wUncached, y: 0, width: wCache, height: 7, fill: '#0d9488' }) : null,
                      wOut > 0 ? h('rect', { x: wUncached + wCache, y: 0, width: wOut, height: 7, fill: '#94a3b8' }) : null))
                })) : h(Notice, null, t('perModelEmpty')))),
          h('div', { style: { display: 'grid', gap: 16, minWidth: 0, alignContent: 'start' } },
            h('section', { className: 'cb-section cb-ring-card' },
              h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageCacheHit')),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 16 } },
                h('svg', { width: ringSize, height: ringSize, viewBox: `0 0 ${ringSize} ${ringSize}`, 'aria-hidden': true, style: { flex: '0 0 auto' } },
                  h('circle', { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: 'none', stroke: 'var(--cb-bg-well)', strokeWidth: 6 }),
                  h('circle', { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: 'none', stroke: hitRatio >= 50 ? T_OK : 'var(--cb-accent)', strokeWidth: 6, strokeDasharray: `${(hitRatio / 100) * ringCirc} ${ringCirc}`, strokeLinecap: 'round', transform: `rotate(-90 ${ringSize / 2} ${ringSize / 2})` })),
                h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
                  h('strong', { className: 'cb-num', style: { fontSize: 26, fontWeight: 700, letterSpacing: '-.03em', color: T_TEXT, lineHeight: 1.05 } }, `${hitRatio}%`),
                  h('span', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, `${fmtNum(cacheTok)} / ${fmtNum(inTok)}`)))),
            failRows.length ? h('section', { className: 'cb-section' },
              h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageFailureBreakdown')),
              h('div', { style: { display: 'grid', gap: 10 } },
                ...failRows.map(([code, count]) => h('div', { key: code, style: { display: 'grid', gap: 4 } },
                  h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 12 } },
                    h('code', { className: 'cb-mono', style: { color: T_WARN, fontWeight: 600 } }, code),
                    h('span', { className: 'cb-num', style: { color: T_MUTED } }, translate(t, 'usageCountTimes', { count }))),
                  h('div', { style: { height: 5, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                    h('div', { style: { width: `${Math.round((count / maxFail) * 100)}%`, height: '100%', borderRadius: 999, background: T_DANGER } })),
                  guidance(code) ? h('span', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45 } }, guidance(code)) : null))))
              : h('section', { className: 'cb-section', style: { borderColor: 'var(--cb-ok-border)', background: 'var(--cb-ok-soft)' } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: T_OK, fontWeight: 500 } },
                    h(Icon, { kind: 'check', size: 15 }),
                    h('span', null, t('usageAllHealthy')))))),
        h('section', { className: 'cb-section' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
            h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, translate(t, 'usageRecentFiltered', { title: t('recentCallsTitle'), count: recent.length })),
            h('button', { type: 'button', disabled: !recent.length, onClick: exportCallsCsv, className: 'cb-btn cb-btn-sm' }, t('exportCsv'))),
          recent.length
            ? h('div', { className: 'cb-log-list' }, ...recent.map((call, index) => h('div', { key: call.id || index, className: 'cb-log-entry' },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 13px', fontSize: 12.5 } },
                  h('span', { className: 'cb-num', style: { color: T_MUTED, fontSize: 11.5 } }, formatTime(call.at)),
                  h('code', { className: 'cb-mono', style: { fontSize: 12, color: T_TEXT } }, call.model || t('unknown')),
                  h('span', { className: 'cb-num', style: { color: T_MUTED, fontSize: 12 } }, (call.durationMs ?? 0) + ' ms'),
                  h('span', { className: 'cb-num', style: { color: T_MUTED, fontSize: 11.5 } }, translate(t, 'usageTokensPair', { input: call.inputTokens ?? 0, output: call.outputTokens ?? 0 })),
                  h('span', { style: { flex: 1, minWidth: 4 } }),
                  h(Chip, { tone: call.state === 'error' ? 'warn' : 'ok', dot: true }, call.state === 'error' ? (call.errorCode || 'ERROR') : 'OK')))))
            : h(Notice, null, t('noUsage')),
          lastCall?.state === 'error' && !(u.recentFailures?.length) ? h('div', { style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED } },
            h(Notice, null, translate(t, 'lastFailed', { code: lastCall.errorCode ?? 'CLI_ERROR' })),
            lastCall.errorMessage ? h(Notice, null, lastCall.errorMessage) : null,
            guidance(lastCall.errorCode ?? 'CLI_ERROR') ? h(Notice, null, guidance(lastCall.errorCode ?? 'CLI_ERROR')) : null,
            lastCall?.id ? h(Notice, null, translate(t, 'diagnosticId', { id: lastCall.id })) : null,
            lastCall?.processDiagnostics ? h(Notice, null, translate(t, 'timeoutDetail', { seconds: Number.isFinite(lastCall.processDiagnostics.elapsedMs) ? (lastCall.processDiagnostics.elapsedMs / 1000).toFixed(2) : t('sizeUnknown'), stdout: sizeValue(lastCall.processDiagnostics.stdoutBytes), stderr: sizeValue(lastCall.processDiagnostics.stderrBytes) })) : null,
            (lastCall?.processDiagnostics?.channel === 'image-jsonl' || region === 'intl' && lastCall?.processDiagnostics?.streamReason) ? h(Notice, null, regionProcessNote(lastCall.processDiagnostics)) : null,
            lastCall?.responseDiagnostics ? h(Notice, null, responseNote(lastCall.responseDiagnostics)) : null,
            budgetNote(lastCall?.diagnostics) ? h(Notice, null, budgetNote(lastCall.diagnostics)) : null) : null,
          u.recentFailures?.length ? h('details', { className: 'cb-details-card', style: { marginTop: 4 } },
            h('summary', { className: 'cb-details-summary' },
              h('span', { style: { color: T_DANGER, display: 'inline-flex' } }, h(Icon, { kind: 'alert', size: 14 })),
              `${t('recentFailures')} (${u.recentFailures.length})`,
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
            h('div', { className: 'cb-details-body', style: { paddingTop: 10 } },
              ...u.recentFailures.map((failure, index) => {
                const techLines = [
                  failure.id ? translate(t, 'diagnosticId', { id: failure.id }) : null,
                  budgetNote(failure.diagnostics),
                  (failure.processDiagnostics?.channel === 'image-jsonl' || (region === 'intl' && failure.processDiagnostics?.streamReason)) ? regionProcessNote(failure.processDiagnostics) : null,
                  failure.responseDiagnostics?.structuredOutputType ? nativeNote(failure.responseDiagnostics) : null,
                  failure.responseDiagnostics ? responseNote(failure.responseDiagnostics) : null
                ].filter(Boolean)
                return h('div', { key: failure.id || index, style: { border: '1px solid var(--cb-border)', borderLeft: `3px solid ${T_DANGER}`, borderRadius: 8, padding: '11px 14px', background: 'var(--cb-bg-elevated)', display: 'grid', gap: 6 } },
                  h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 } },
                      h(Chip, { tone: 'warn', dot: true }, failure.errorCode || 'CLI_ERROR'),
                      h('code', { className: 'cb-mono', style: { fontSize: 12.5, fontWeight: 600, color: T_TEXT, overflowWrap: 'anywhere' } }, failure.model || t('unknown'))),
                    h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                      h('span', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, formatTime(failure.at)),
                      failure.id ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: async () => { try { await copyText(failure.id); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('copyIdBtn')) : null)),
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
                    return parts.length ? h('div', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, parts.join(' · ')) : null
                  })(),
                  guidance(failure.errorCode) ? h('div', { style: { fontSize: 12, color: T_MUTED, lineHeight: 1.5 } }, guidance(failure.errorCode)) : null,
                  techLines.length ? h('details', { style: { marginTop: 2 } },
                    h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED, display: 'inline-flex', alignItems: 'center', gap: 5 } }, h(Chevron, { size: 11 }), t('technicalDiagnostics')),
                    h('div', { className: 'cb-mono', style: { display: 'grid', gap: 4, marginTop: 6, padding: '8px 10px', borderRadius: 6, background: 'var(--cb-bg-well)', fontSize: 11.5, color: T_MUTED, lineHeight: 1.5 } },
                      ...techLines.map((line, i) => h('div', { key: i, style: { overflowWrap: 'anywhere' } }, line)))) : null)
              }))) : null))
    })
