    // 模型目录页签：独立管理本地筛选、排序与多选状态，避免输入搜索词触发其他页签重渲染
    const ModelsTab = React.memo(function ModelsTab({
      active, t, catalog, hiddenList, action, dirty, readOnly, snapshotReady,
      mountedRef, setAction, clearNotice, postAction, refreshModels, showOk, showError
    }) {
      const [search, setSearch] = React.useState('')
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      const [sortKey, setSortKey] = React.useState('')
      const [sortDir, setSortDir] = React.useState(1)
      const [lastBatch, setLastBatch] = React.useState(null)
      const [capImages, setCapImages] = React.useState(false)
      const [capReasoning, setCapReasoning] = React.useState(false)
      const [capLowMult, setCapLowMult] = React.useState(false)
      const [modelStateFilter, setModelStateFilter] = React.useState('all')

      const cellStyle = { padding: '7px 8px', borderBottom: `1px solid ${T_LINE}`, textAlign: 'left', verticalAlign: 'top' }
      const thCellStyle = { ...cellStyle, fontSize: 12, fontWeight: 500, color: T_MUTED }

      const memoModels = React.useMemo(() => {
        const models = Array.isArray(catalog?.models) ? catalog.models : []
        const hiddenModels = new Set(Array.isArray(hiddenList) ? hiddenList : [])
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
          // 未指定排序列时默认已启用模型在前；点击任意表头列后按选定列与方向全局排序，相等再以状态稳定兜底
          if (!sortKey) return byState
          const va = sortVal(a, sortKey); const vb = sortVal(b, sortKey)
          const base = typeof va === 'string' ? va.localeCompare(vb) : va - vb
          if (base !== 0) return base * sortDir
          return byState
        })
        const enabledCount = models.filter((item) => !hiddenModels.has(item.id)).length
        const maxCtxWindow = Math.max(1, ...models.map((m) => Number(m.contextWindow) || 0))
        return { list: models, hidden: hiddenModels, filtered, shown, enabledCount, maxCtxWindow }
      }, [catalog?.models, hiddenList, modelStateFilter, search, capImages, capReasoning, capLowMult, sortKey, sortDir])

      const { list: models, hidden: hiddenModels, shown, enabledCount, maxCtxWindow } = memoModels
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

      return h(SettingsSection, { active: active ? 'models' : '', group: 'models', style: sectionStyle(), 'aria-label': t('models') },
        h(SectionHeading, {
          kind: 'models',
          actions: h('div', { style: { ...rowStyle, gap: 8, flexWrap: 'nowrap', padding: 0 } },
            h(Chip, { tone: enabledCount ? 'ok' : 'plain' }, translate(t, 'modelsEnabledChip', { total: models.length, enabled: enabledCount })),
            Number.isFinite(catalog?.fetchedAt) ? h('span', { style: { fontSize: 12, color: T_MUTED, whiteSpace: 'nowrap' } }, translate(t, 'modelsUpdatedAt', { time: formatTime(catalog.fetchedAt) })) : null,
            h('button', { type: 'button', disabled: !!action || dirty || !snapshotReady, onClick: refreshModels, style: { ...buttonStyle, padding: '6px 10px' } }, action === 'refreshModels' || catalog?.state === 'checking' ? t('refreshing') : t('refreshModels')))
        }, t('models')),
        !models.length ? h(Notice, null, catalog?.errorMessage || t('catalogEmpty')) : null,
        catalog?.state === 'stale' ? h(Notice, null, translate(t, 'catalogStale', { message: catalog.errorMessage })) : null,
        h('div', { style: { ...rowStyle, gap: 8, fontSize: 12, color: T_MUTED } },
          h(Notice, null, t('imagesShort')),
          h(SafeExternalLink, { href: t('toolCoverageUrl') }, t('toolCoverage')),
          h(Hint, { label: t('hintShow') }, t('imagesHelp'))),
        models.length ? h(React.Fragment, null,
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
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capImages, onClick: () => setCapImages((v) => !v), style: { border: `1px solid ${capImages ? T_LINE_STRONG : 'transparent'}`, padding: '3px 9px', borderRadius: 4, font: 'inherit', fontSize: 12, cursor: 'pointer', background: capImages ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent', color: capImages ? T_TEXT : T_MUTED, fontWeight: capImages ? 600 : 400 } }, t('images')),
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capReasoning, onClick: () => setCapReasoning((v) => !v), style: { border: `1px solid ${capReasoning ? T_LINE_STRONG : 'transparent'}`, padding: '3px 9px', borderRadius: 4, font: 'inherit', fontSize: 12, cursor: 'pointer', background: capReasoning ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent', color: capReasoning ? T_TEXT : T_MUTED, fontWeight: capReasoning ? 600 : 400 } }, t('efforts')),
                h('button', { type: 'button', className: 'cb-seg-btn', 'aria-pressed': capLowMult, onClick: () => setCapLowMult((v) => !v), style: { border: `1px solid ${capLowMult ? T_LINE_STRONG : 'transparent'}`, padding: '3px 9px', borderRadius: 4, font: 'inherit', fontSize: 12, cursor: 'pointer', background: capLowMult ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent', color: capLowMult ? T_TEXT : T_MUTED, fontWeight: capLowMult ? 600 : 400 } }, '≤1×')))),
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
                const activeSort = sortKey === key
                const cycle = () => {
                  if (!activeSort) { setSortKey(key); setSortDir(1) }
                  else if (sortDir === 1) setSortDir(-1)
                  else { setSortKey(''); setSortDir(1) }
                }
                return h('th', { key, scope: 'col', 'aria-sort': activeSort ? (sortDir === 1 ? 'ascending' : 'descending') : 'none', style: { ...thCellStyle, whiteSpace: 'nowrap' } },
                  sortable ? h('button', { type: 'button', onClick: cycle, title: t('sortHint'), style: { ...buttonStyle, padding: '2px 5px', border: 0, fontSize: 12, color: activeSort ? T_TEXT : T_MUTED, fontWeight: activeSort ? 600 : 500 } },
                    t(key), activeSort ? (sortDir === 1 ? ' ↑' : ' ↓') : '') : t(key))
              }),
              h('th', { scope: 'col', style: { ...thCellStyle, whiteSpace: 'nowrap', width: 56, textAlign: 'right' } }, t('modelEnable')))),
            h('tbody', null,
              ...shown.map((item) => {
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
          h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: 'right' } }, t('creditsNote'))))
    })
