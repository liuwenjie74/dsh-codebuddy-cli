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
      }, [snapshotReady, activeRegion, active, usageUrl, usageRange, usageFrom, usageTo, usageModel, usageRefreshSeq, usage?.calls])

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
      const cellStyle = { padding: '7px 8px', borderBottom: `1px solid ${T_LINE}`, textAlign: 'left', verticalAlign: 'top' }
      const thCellStyle = { ...cellStyle, fontSize: 12, fontWeight: 500, color: T_MUTED }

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
      const ringR = 16, ringC = 2 * Math.PI * ringR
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

      return h('div', { style: { display: active ? 'grid' : 'none', gap: 16, minWidth: 0 }, 'aria-label': t('usage') },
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
        h('section', { style: { ...sectionStyle(), opacity: usageLoading ? .6 : 1, transition: 'opacity .15s ease' } },
          h(SectionHeading, { kind: 'usage', hint: h(Hint, { label: t('hintShow') }, t('usageNote')), actions: failTotal > 0 ? h(Chip, { tone: 'warn' }, `${t('statFailures')} ${failTotal}`) : null }, t('usageOverview')),
          h('div', { className: 'cb-metric-strip' },
            ...[
              ['calls', t('usageCallsInRange'), totals.calls ?? 0],
              ['okCalls', t('usageSucceededCalls'), totals.okCalls ?? 0],
              ['usageInput', t('usageInput'), fmtNum(inTok)],
              ['usageCache', t('usageCache'), fmtNum(cacheTok)],
              ['usageOutput', t('usageOutput'), fmtNum(outTok)]
            ].map(([key, labelText, val]) =>
              h('div', { key, className: 'cb-metric-item' },
                h('div', { style: { fontSize: 11.5, color: T_MUTED } }, labelText),
                h('div', { style: { fontSize: 20, fontWeight: 600, marginTop: 3, letterSpacing: '-.02em', color: T_TEXT, fontVariantNumeric: 'tabular-nums' } }, String(val))))),
          h('div', { style: { fontSize: 11.5, color: T_MUTED, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', null, translate(t, 'usageTotals', { calls: totals.calls ?? 0, input: inTok, output: outTok, read: cacheTok })),
            activeCalls > 0 ? h(Chip, { tone: 'ok' }, translate(t, 'active', { count: activeCalls })) : null,
            u.modelFallback ? h(Chip, { tone: 'warn' }, translate(t, 'modelFallbackNotice', { requested: u.modelFallback.requested, used: u.modelFallback.used })) : null),
          region === 'intl' && usage ? h('div', { style: { fontSize: 11.5, color: T_MUTED } }, translate(t, 'outcomeTotals', { cancelled: u.cancelledRequests ?? 0, offloads: u.imageOffloadRequests ?? 0, images: u.offloadImagesRequested ?? 0, history: u.historyOffloadedImages ?? 0 })) : null),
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
                      key: b.key, calls: b.calls, errors: b.errorCalls,
                      input: b.inputTokens, output: b.outputTokens, avg: b.avgDurationMs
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
        h('section', { style: sectionStyle() },
          h('span', { style: { fontWeight: 600, fontSize: 13.5, letterSpacing: '-.01em', color: T_TEXT } }, t('perModelTitle')),
          perModel.length
            ? h('div', { style: { overflowX: 'auto' } }, h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 13 } },
              h('thead', null, h('tr', null, ...['modelName', 'colCalls', 'usageInput', 'usageCache', 'usageOutput', 'multiplier'].map((key) => h('th', { key, scope: 'col', style: { ...thCellStyle, whiteSpace: 'nowrap' } }, t(key))))),
              h('tbody', null, ...perModel.map((row) => {
                const found = modelList.find((item) => item.id === row.model)
                return h('tr', { key: row.model },
                  h('td', { style: cellStyle }, h('code', { style: { fontSize: 12, overflowWrap: 'anywhere' } }, row.model)),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.calls ?? 0)),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.inputTokens ?? 0)),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.cacheReadTokens ?? 0)),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } }, String(row.outputTokens ?? 0)),
                  h('td', { style: { ...cellStyle, whiteSpace: 'nowrap' } }, found && typeof found.multiplier === 'number' ? '×' + found.multiplier : t('unknown')))
              }))))
            : h(Notice, null, t('perModelEmpty'))),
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
            (lastCall?.processDiagnostics?.channel === 'image-jsonl' || region === 'intl' && lastCall?.processDiagnostics?.streamReason) ? h(Notice, null, regionProcessNote(lastCall.processDiagnostics)) : null,
            lastCall?.responseDiagnostics ? h(Notice, null, responseNote(lastCall.responseDiagnostics)) : null,
            budgetNote(lastCall?.diagnostics) ? h(Notice, null, budgetNote(lastCall.diagnostics)) : null) : null,
          u.recentFailures?.length ? h('details', { open: true, style: { marginTop: 4 } },
            h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13.5, color: T_TEXT, marginBottom: 8 } }, `${t('recentFailures')} (${u.recentFailures.length})`),
            h('div', { style: { display: 'grid', gap: 10, marginTop: 8 } },
              ...u.recentFailures.map((failure, index) => {
                const techLines = [
                  failure.id ? translate(t, 'diagnosticId', { id: failure.id }) : null,
                  budgetNote(failure.diagnostics),
                  (failure.processDiagnostics?.channel === 'image-jsonl' || (region === 'intl' && failure.processDiagnostics?.streamReason)) ? regionProcessNote(failure.processDiagnostics) : null,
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
    })
