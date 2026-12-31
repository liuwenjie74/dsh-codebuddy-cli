    // 模型目录页签：独立管理本地筛选、排序与多选状态，避免输入搜索词触发其他页签重渲染
    const ModelsTab = React.memo(function ModelsTab({
      active, region = 'cn', t, catalog, hiddenList, action, dirty, readOnly, snapshotReady,
      mountedRef, setAction, clearNotice, postAction, refreshModels, showOk, showError
    }) {
      const [search, setSearch] = React.useState('')
      const deferredSearch = typeof React.useDeferredValue === 'function' ? React.useDeferredValue(search) : search
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      const [sortKey, setSortKey] = React.useState('')
      const [sortDir, setSortDir] = React.useState(1)
      const [lastBatch, setLastBatch] = React.useState(null)
      const [capImages, setCapImages] = React.useState(false)
      const [capReasoning, setCapReasoning] = React.useState(false)
      const [capLowMult, setCapLowMult] = React.useState(false)
      const [modelStateFilter, setModelStateFilter] = React.useState('all')

      const memoModels = React.useMemo(() => {
        const models = Array.isArray(catalog?.models) ? catalog.models : []
        const hiddenModels = new Set(Array.isArray(hiddenList) ? hiddenList : [])
        const q = deferredSearch.toLowerCase()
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
          // 未指定排序列时默认已启用模型在前；点击任意表头列后按选定列与方向全局排序，相等再以状态稳定兜底
          if (!sortKey) return byState
          const va = sortVal(a, sortKey); const vb = sortVal(b, sortKey)
          const base = typeof va === 'string' ? va.localeCompare(vb) : va - vb
          if (base !== 0) return base * sortDir
          return byState
        })
        const enabledCount = models.filter((item) => !hiddenModels.has(item.id)).length
        const hiddenCount = models.length - enabledCount
        const maxCtxWindow = Math.max(1, ...models.map((m) => Number(m.contextWindow) || 0))
        return { list: models, hidden: hiddenModels, hiddenCount, filtered, shown, enabledCount, maxCtxWindow }
      }, [catalog?.models, hiddenList, modelStateFilter, deferredSearch, capImages, capReasoning, capLowMult, sortKey, sortDir])

      const { list: models, hidden: hiddenModels, hiddenCount, shown, enabledCount, maxCtxWindow } = memoModels
      const selectedModels = models.filter((item) => selectedIds.has(item.id))

      const toggleModelBatch = async (ids, enabled, record = true) => {
        if (action || dirty || !ids.length) return
        setAction('modelVisibility'); clearNotice()
        try {
          await postAction('setModelVisibility', { ids, enabled })
          if (!mountedRef.current) return
          setSelectedIds(new Set())
          if (record) setLastBatch({ ids: [...ids], enabled })
          showOk(translate(t, 'batchSaved', { count: ids.length }))
        } catch (error) {
          if (mountedRef.current) showError(error?.code === 'MODEL_VISIBILITY_LAST' ? t('modelVisibilityLast') : t('modelVisibilityFailed'))
        } finally {
          if (mountedRef.current) setAction('')
        }
      }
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

      return h(SettingsSection, { active: active ? 'models' : '', group: 'models', role: 'tabpanel', id: `cb-panel-${region}-models`, 'aria-labelledby': `cb-tab-${region}-models` },
        h(SectionHeading, {
          kind: 'models',
          actions: h('div', { style: { ...rowStyle, gap: 8, flexWrap: 'wrap' } },
            h(Chip, { tone: enabledCount ? 'ok' : 'plain', dot: enabledCount > 0 }, translate(t, 'modelsEnabledChip', { total: models.length, enabled: enabledCount })),
            Number.isFinite(catalog?.fetchedAt) ? h('span', { style: { fontSize: 12, color: T_MUTED, whiteSpace: 'nowrap' } }, translate(t, 'modelsUpdatedAt', { time: formatTime(catalog.fetchedAt) })) : null,
            h('button', { type: 'button', disabled: !!action || dirty || !snapshotReady, onClick: refreshModels, className: 'cb-btn cb-btn-sm' }, action === 'refreshModels' || catalog?.state === 'checking' ? t('refreshing') : t('refreshModels')))
        }, t('models')),
        !models.length ? h(Notice, null, catalog?.errorMessage || t('catalogEmpty')) : null,
        catalog?.state === 'stale' ? h(Notice, null, translate(t, 'catalogStale', { message: catalog.errorMessage })) : null,
        models.length ? h(React.Fragment, null,
          h('div', { className: 'cb-toolbar', style: selectedModels.length ? { borderColor: 'var(--cb-brand-border)', background: 'var(--cb-brand-soft)' } : undefined },
            h('div', { className: 'cb-toolbar-row' },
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
              h('input', { type: 'search', className: 'cb-input', value: search, onChange: (event) => setSearch(event.target.value), placeholder: t('searchModels'), 'aria-label': t('searchModels'), style: { flex: '1 1 180px', minWidth: 150, maxWidth: 320, minHeight: 28, fontSize: 12.5 } }),
              h('div', { role: 'group', 'aria-label': t('modelCapabilitiesAria'), className: 'cb-seg' },
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capImages, onClick: () => setCapImages((v) => !v) }, t('images')),
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capReasoning, onClick: () => setCapReasoning((v) => !v) }, t('efforts')),
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capLowMult, onClick: () => setCapLowMult((v) => !v) }, '≤1×'))),
            h('div', { className: 'cb-toolbar-row' },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: T_MUTED } },
                h('span', null, t('imagesShort')),
                h(SafeExternalLink, { href: t('toolCoverageUrl') }, `${t('toolCoverage')} ↗`),
                h(Hint, { label: t('hintShow') }, t('imagesHelp'))),
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => toggleSelectedModels(false), className: 'cb-btn cb-btn-sm' }, selectedModels.length ? `${t('disableSelected')} (${selectedModels.length})` : t('disableSelected')),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => toggleSelectedModels(true), className: selectedModels.length ? 'cb-btn cb-btn-sm cb-btn-primary' : 'cb-btn cb-btn-sm' }, selectedModels.length ? `${t('enableSelected')} (${selectedModels.length})` : t('enableSelected')),
                h('button', { type: 'button', disabled: !selectedModels.length || !!action || dirty || readOnly, onClick: () => setSelectedIds(new Set()), className: 'cb-btn cb-btn-sm cb-btn-ghost' }, t('clearSelection')),
                lastBatch ? h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: undoBatch, className: 'cb-btn cb-btn-sm' }, t('undoBatch')) : null))),
          h('div', { className: 'cb-table-wrap', role: 'region', tabIndex: 0, 'aria-label': t('models'), style: { maxHeight: 540 } }, h('table', { className: 'cb-table' },
            h('thead', null, h('tr', null,
              h('th', { scope: 'col', style: { width: 34 } }, h('input', {
                type: 'checkbox',
                'aria-label': t('selectAll'),
                checked: shown.length > 0 && shown.every((item) => selectedIds.has(item.id)),
                disabled: !!action || dirty || readOnly || shown.length === 0,
                onChange: (event) => { if (event.target.checked) selectShownModels(); else deselectShownModels() }
              })),
              ...['modelName', 'modelState', 'multiplier', 'efforts', 'context', 'images'].map((key) => {
                const sortable = ['modelName', 'modelState', 'multiplier', 'context'].includes(key)
                const numericCol = key === 'multiplier' || key === 'context'
                const activeSort = sortKey === key
                const cycle = () => {
                  if (!activeSort) { setSortKey(key); setSortDir(1) }
                  else if (sortDir === 1) setSortDir(-1)
                  else { setSortKey(''); setSortDir(1) }
                }
                return h('th', { key, scope: 'col', className: numericCol ? 'cb-th-num' : undefined, ...(sortable ? { 'aria-sort': activeSort ? (sortDir === 1 ? 'ascending' : 'descending') : 'none' } : {}) },
                  sortable ? h('button', { type: 'button', onClick: cycle, title: t('sortHint'), className: 'cb-btn cb-btn-ghost cb-btn-sm', style: { minHeight: 24, padding: '0 4px', fontSize: 11.5, color: activeSort ? T_TEXT : T_MUTED, fontWeight: activeSort ? 650 : 600 } },
                    t(key), activeSort ? (sortDir === 1 ? ' ↑' : ' ↓') : '') : t(key))
              }),
              h('th', { scope: 'col', className: 'cb-th-num', style: { width: 62 } }, t('modelEnable')))),
            h('tbody', null,
              ...shown.map((item) => {
                const modelEnabled = !hiddenModels.has(item.id)
                return h('tr', { key: item.id, className: modelEnabled ? undefined : 'cb-row-disabled' },
                  h('td', { style: { whiteSpace: 'nowrap' } }, h('input', {
                    type: 'checkbox', checked: selectedIds.has(item.id), disabled: !!action || dirty || readOnly,
                    'aria-label': `${t('selectColumn')} ${item.name}`,
                    onChange: (event) => toggleSelection(item.id, event.target.checked)
                  })),
                  h('td', null,
                    h('div', { style: { fontWeight: 600, color: T_TEXT } }, item.name),
                    h('code', { className: 'cb-mono', style: { color: T_MUTED, fontSize: 11.5, overflowWrap: 'anywhere' } }, item.id)),
                  h('td', { style: { whiteSpace: 'nowrap' } }, h(Chip, { tone: modelEnabled ? 'ok' : 'plain', dot: modelEnabled }, t(modelEnabled ? 'modelEnabled' : 'modelDisabled'))),
                  h('td', { className: 'cb-td-num', style: { whiteSpace: 'nowrap' } }, typeof item.multiplier === 'number'
                    ? (item.multiplier >= 2 ? h(Chip, { tone: 'warn' }, `×${item.multiplier}`) : h('span', { className: 'cb-mono' }, `×${item.multiplier}`))
                    : item.credits || t('unknown')),
                  h('td', { style: { color: T_MUTED, fontSize: 12 } }, item.efforts?.map((option) => option.id).join(' / ') || t('noEffort')),
                  h('td', { className: 'cb-td-num', style: { whiteSpace: 'nowrap' } }, item.contextWindow
                    ? h('div', { style: { display: 'grid', gap: 4, minWidth: 86, justifyItems: 'end' } },
                        h('span', { className: 'cb-mono', style: { fontSize: 12 } }, item.contextWindow.toLocaleString()),
                        h('div', { style: { width: '100%', height: 4, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                          h('div', { style: { width: `${Math.max(8, Math.round((item.contextWindow / maxCtxWindow) * 100))}%`, height: '100%', background: 'var(--cb-accent)', borderRadius: 999 } })))
                    : t('unknown')),
                  h('td', { style: { whiteSpace: 'nowrap' } }, item.supportsImages === true
                    ? h(Chip, { tone: 'brand' }, t('imagesYes'))
                    : h('span', { style: { color: T_MUTED, fontSize: 12 } }, t('imagesNo'))),
                  h('td', { className: 'cb-td-num cb-td-action', style: { whiteSpace: 'nowrap' } }, h(Switch, { checked: modelEnabled, disabled: !!action || dirty || readOnly, label: `${t('modelEnable')} ${item.name}`, onChange: (next) => toggleModel(item.id, next) })))
              }),
              !shown.length ? h('tr', null, h('td', { colSpan: 8, style: { padding: 0 } }, h(EmptyState, {
                icon: 'models',
                title: t('noMatches'),
                actionLabel: (search || modelStateFilter !== 'all' || capImages || capReasoning || capLowMult) ? t('resetFilters') : '',
                onAction: () => { setSearch(''); setModelStateFilter('all'); setCapImages(false); setCapReasoning(false); setCapLowMult(false) }
              }))) : null)))) : null,
        h('div', { style: { ...rowStyle, justifyContent: 'space-between', alignItems: 'center', gap: 12 } },
          h('span', { style: { fontSize: 12.5, color: T_MUTED } }, translate(t, 'modelsSelectionStatus', { total: models.length, selected: selectedModels.length, hidden: hiddenCount })),
          h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: 'right' } }, t('creditsNote'))))
    })
