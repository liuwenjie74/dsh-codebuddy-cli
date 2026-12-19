    // 用量图表展示子组件：从 44-tab-usage.js 拆离趋势柱图、分模型堆叠条与缓存命中率环形图，
    // 严格保持既有 ARIA 角色（group/img/button/status）、tabIndex 与键盘/Tooltip 交互一致。
    const UsageTrendChart = React.memo(function UsageTrendChart({
      t, buckets, bucketUnit, usageChartMode, setUsageChartMode,
      hoverBucketIdx, setHoverBucketIdx, hoveredBucket, maxBucketVal, bucketVal, fmtNum
    }) {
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
      const trendLabel = bucketUnit === 'hour' ? t('usageTrendHourly') : t('usageTrendDaily')
      return h('section', { className: 'cb-section' },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
          h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, trendLabel),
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
          h('svg', { role: 'group', 'aria-label': trendLabel, viewBox: `0 0 ${vbW} ${vbH}`, width: '100%', height: 152, style: { display: 'block', overflow: 'visible' } },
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
            }, buckets[ti]?.label || '')))),
        h('div', { style: { display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: T_MUTED, flexWrap: 'wrap', gap: 8 } },
          h('span', null, `${buckets[0]?.label || ''} → ${buckets[buckets.length - 1]?.label || ''}`),
          h('span', null, usageChartMode === 'tokens'
            ? translate(t, 'usagePeakTokens', { val: fmtNum(maxBucketVal) })
            : usageChartMode === 'calls'
              ? translate(t, 'usagePeakCalls', { val: maxBucketVal })
              : translate(t, 'usagePeakDuration', { val: maxBucketVal }))))
    })

    const UsageModelBreakdown = React.memo(function UsageModelBreakdown({ t, perModel, modelList, maxModelTok, fmtNum }) {
      return h('section', { className: 'cb-section' },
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
          })) : h(Notice, null, t('perModelEmpty')))
    })

    const UsageCacheHitRing = React.memo(function UsageCacheHitRing({ t, ringSize, ringRadius, ringCirc, hitRatio, cacheTok, inTok, fmtNum }) {
      return h('section', { className: 'cb-section cb-ring-card' },
        h('span', { style: { fontWeight: 600, fontSize: 13.5, color: T_TEXT } }, t('usageCacheHit')),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 16 } },
          h('svg', { width: ringSize, height: ringSize, viewBox: `0 0 ${ringSize} ${ringSize}`, 'aria-hidden': true, style: { flex: '0 0 auto' } },
            h('circle', { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: 'none', stroke: 'var(--cb-bg-well)', strokeWidth: 6 }),
            h('circle', { cx: ringSize / 2, cy: ringSize / 2, r: ringRadius, fill: 'none', stroke: hitRatio >= 50 ? T_OK : 'var(--cb-accent)', strokeWidth: 6, strokeDasharray: `${(hitRatio / 100) * ringCirc} ${ringCirc}`, strokeLinecap: 'round', transform: `rotate(-90 ${ringSize / 2} ${ringSize / 2})` })),
          h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
            h('strong', { className: 'cb-num', style: { fontSize: 26, fontWeight: 700, letterSpacing: '-.03em', color: T_TEXT, lineHeight: 1.05 } }, `${hitRatio}%`),
            h('span', { className: 'cb-num', style: { fontSize: 12, color: T_MUTED } }, `${fmtNum(cacheTok)} / ${fmtNum(inTok)}`))))
    })
