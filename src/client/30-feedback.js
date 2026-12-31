    const PANEL_ID = 'codebuddy-cli'
    // 按需懒初始化反馈打包工具：首屏正常态不分配 CRC32 查找表与打包闭包，仅在用户展开反馈或降级态时实例化
    let cachedFeedbackKit = null
    const getFeedbackKit = () => (cachedFeedbackKit ??= createFeedbackKit())
    function IssueFeedback({ t, region, statusUrl, diagnosticsUrl, config, dirty, active = true, logTools, embedded = false }) {
      const feedbackKit = React.useMemo(() => getFeedbackKit(), [])
      const [form, setForm] = React.useState({})
      const [pictures, setPictures] = React.useState([])
      const [attachments, setAttachments] = React.useState([])
      const [detailed, setDetailed] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const [available, setAvailable] = React.useState(null)
      const [logLoading, setLogLoading] = React.useState(false)
      const [localReport, setLocalReport] = React.useState(null)
      const [localCandidate, setLocalCandidate] = React.useState(null)
      const [localConfirmed, setLocalConfirmed] = React.useState(false)
      const [eventSearch, setEventSearch] = React.useState('')
      const [showAllEvents, setShowAllEvents] = React.useState(false)
      const logSequence = React.useRef(0)
      const [prepared, setPrepared] = React.useState(null)
      const [consent, setConsent] = React.useState(false)
      const lock = React.useRef(false)
      const mounted = React.useRef(true)
      const urls = React.useRef(new Set())
      const controllers = React.useRef(new Set())
      const feedbackTimers = React.useRef(new Set())
      React.useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
          for (const ctrl of controllers.current) { try { ctrl.abort() } catch {} }
          controllers.current.clear()
          for (const id of feedbackTimers.current) clearTimeout(id)
          feedbackTimers.current.clear()
          for (const url of urls.current) URL.revokeObjectURL(url)
          urls.current.clear()
        }
      }, [])
      const invalidate = () => { setPrepared(null); setConsent(false); setMessage('') }
      const edit = (key, value) => { invalidate(); setForm(old => ({ ...old, [key]: value })) }
      const getJson = async (url, detail = false, externalController = null) => {
        const controller = externalController || new AbortController()
        controllers.current.add(controller)
        const timeout = setTimeout(() => controller.abort(), 15000)
        try {
          const response = await fetch(url, { signal: controller.signal, cache: 'no-store', ...(detail ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' }, body: JSON.stringify({ action: 'exportDetailedLogs' }) } : {}) })
          if (!response.ok) throw Error('unavailable')
          return await response.json()
        } finally {
          clearTimeout(timeout)
          controllers.current.delete(controller)
        }
      }
      const refresh = async (manual = true, externalController = null) => {
        const sequence = ++logSequence.current
        setLogLoading(true)
        if (manual) invalidate()
        try {
          const result = await getJson(diagnosticsUrl, false, externalController)
          if (!Array.isArray(result?.entries)) throw Error('invalid diagnostic report')
          if (!mounted.current || sequence !== logSequence.current) return
          setAvailable(feedbackKit.logs(result, false)); setMessage(t('feedbackReady'))
        } catch { if (mounted.current && sequence === logSequence.current) { setAvailable(null); setMessage(t('feedbackNoLogs')) } }
        finally { if (mounted.current && sequence === logSequence.current) setLogLoading(false) }
      }
      React.useEffect(() => {
        if (!active) { setLogLoading(false); return }
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        if (!localReport) void refresh(false, controller)
        return () => {
          logSequence.current++
          try { controller?.abort() } catch {}
        }
      }, [active, localReport, diagnosticsUrl])
      const chooseLocalLog = async event => {
        const file = event.target.files?.[0]; event.target.value = ''
        if (!file || lock.current) return
        lock.current = true; setBusy(true); invalidate(); setLocalCandidate(null); setLocalConfirmed(false)
        try {
          if (!/\.json$/iu.test(file.name) || /^(?:auth|credentials?|tokens?|cookies?|secrets?)(?:[._-]|$)/iu.test(file.name) || file.size > 4 * 1024 * 1024) throw Error('log-file')
          const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
          if (!mounted.current) return
          setLocalCandidate(feedbackKit.importLogs(text, region))
        } catch (error) { if (mounted.current) setMessage(t(error.message === 'log-region' ? 'feedbackLocalWrongRegion' : 'feedbackLocalFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const useLocalLog = () => {
        if (!localCandidate || !localCandidate.regionVerified && !localConfirmed) return
        logSequence.current++; setLogLoading(false); invalidate()
        setLocalReport(localCandidate); setAvailable(feedbackKit.logs(localCandidate.report, false)); setLocalCandidate(null)
      }
      const useAutomaticLog = () => {
        invalidate(); setLocalCandidate(null)
        if (localReport) setLocalReport(null)
        else void refresh()
      }
      const choosePictures = async event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        if (!files.length || lock.current) return
        invalidate(); lock.current = true; setBusy(true)
        const added = []
        try {
          if (pictures.length + files.length > 6 || files.reduce((s, f) => s + f.size, 0) > 20 * 1024 * 1024) throw Error('size')
          for (const file of files) {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error('image')
            feedbackKit.inspectImage(new Uint8Array(await file.arrayBuffer()), file.type)
            const bitmap = await createImageBitmap(file)
            let png
            try {
              if (bitmap.width * bitmap.height > 16000000 || Math.max(bitmap.width, bitmap.height) > 8192) throw Error('dimensions')
              const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
              const context = canvas.getContext('2d'); if (!context) throw Error('canvas')
              context.drawImage(bitmap, 0, 0)
              png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
            } finally { bitmap.close() }
            if (!png || png.size > 5 * 1024 * 1024) throw Error('converted size')
            const bytes = new Uint8Array(await png.arrayBuffer()), url = URL.createObjectURL(png)
            urls.current.add(url); added.push({ bytes, url })
          }
          if (!mounted.current) {
            for (const item of added) { URL.revokeObjectURL(item.url); urls.current.delete(item.url) }
            return
          }
          if ([...pictures, ...added].reduce((s, f) => s + f.bytes.length, 0) > 20 * 1024 * 1024) throw Error('total')
          setPictures(old => [...old, ...added])
        } catch { for (const item of added) { URL.revokeObjectURL(item.url); urls.current.delete(item.url) } if (mounted.current) setMessage(t('feedbackImageFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const chooseAttachments = async event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        if (!files.length || lock.current) return
        invalidate(); lock.current = true; setBusy(true)
        try {
          if (attachments.length + files.length > 3 || files.reduce((s, f) => s + f.size, 0) > 4 * 1024 * 1024) throw Error('size')
          const added = []
          for (const file of files) {
            if (!/\.(txt|md|json|log)$/iu.test(file.name) || /^(?:auth|credentials?|tokens?|cookies?|secrets?)(?:[._-]|$)/iu.test(file.name) || file.size > 4 * 1024 * 1024) throw Error('type')
            const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
            if (text.includes('\0')) throw Error('binary')
            // 为每个补充文本附件生成稳定唯一 id，防止增删条目时 key 索引漂移
            added.push({ id: (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, text })
          }
          if ([...attachments, ...added].reduce((s, x) => s + new TextEncoder().encode(x.text).length, 0) > 4 * 1024 * 1024) throw Error('total')
          if (!mounted.current) return
          setAttachments(old => [...old, ...added])
        } catch { if (mounted.current) setMessage(t('feedbackAttachmentFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const prepare = async () => {
        if (lock.current) return
        const invalid = feedbackKit.validate(form, pictures)
        if (invalid) { setMessage(t('feedbackInvalid') + t(invalid === 'screenshots' ? 'feedbackScreenshots' : 'feedback' + invalid)); return }
        lock.current = true; setBusy(true); invalidate()
        try {
          const [logResult, statusResult] = await Promise.allSettled([localReport ? Promise.resolve(localReport.report) : getJson(diagnosticsUrl, detailed), getJson(statusUrl)])
          if (!mounted.current) return
          const report = logResult.status === 'fulfilled' && Array.isArray(logResult.value?.entries) ? logResult.value : null
          if (report) setAvailable(feedbackKit.logs(report, false))
          const next = await feedbackKit.prepare({ form, pictures, attachments, detailed, report, region, config, logSource: localReport ? 'local-file' : 'automatic', localRegionConfirmed: !!localReport, logRegionEvidence: localReport ? localReport.regionVerified ? 'file-metadata' : 'user-confirmed' : 'none', status: statusResult.status === 'fulfilled' ? statusResult.value : null,
            browser: { userAgent: navigator.userAgent, language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffset: String(new Date().getTimezoneOffset()) } })
          if (!mounted.current) return
          setPrepared(next)
          if (!report) setMessage(t('feedbackNoLogs'))
          else if (form.diagnosticId && next.document.automatic.diagnosticMatch !== 'exact-id') setMessage(t('feedbackNoMatch'))
        } catch { if (mounted.current) setMessage(t('feedbackFailure')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const download = async () => {
        if (lock.current || !prepared || !consent) return
        lock.current = true; setBusy(true)
        try {
          const blob = await feedbackKit.archive(prepared.files)
          if (!mounted.current) return
          const url = URL.createObjectURL(blob)
          urls.current.add(url)
          const anchor = document.createElement('a'); anchor.href = url; anchor.download = prepared.name
          document.body.appendChild(anchor); anchor.click(); anchor.remove()
          const tid = setTimeout(() => { feedbackTimers.current.delete(tid); URL.revokeObjectURL(url); urls.current.delete(url) }, 60000)
          feedbackTimers.current.add(tid)
          setMessage(t('feedbackDownloaded'))
        } catch { if (mounted.current) setMessage(t('feedbackFailure')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const required = new Set(['title', 'actual'])
      const recommended = new Set(['steps', 'expected', 'errorText', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'tool', 'context', 'frequency'])
      // Priority is a small coloured dot, not a literal '#'. The hash used to be
      // rendered as UI text, which read like a stray markdown symbol and put a
      // "# " prefix in front of every field title.
      const mark = tier => h('span', { 'data-feedback-priority': tier, title: t('feedbackTier' + tier), 'aria-hidden': true, style: { flex: '0 0 auto', width: 6, height: 6, borderRadius: 999, background: tier === 'required' ? T_DANGER : tier === 'recommended' ? T_WARN : T_MUTED, marginRight: 7 } })
      const field = (key, multiline = false) => h('label', { key, className: 'cb-form-item' },
        h('span', { className: 'cb-form-label', style: { color: T_TEXT } }, mark(required.has(key) ? 'required' : recommended.has(key) ? 'recommended' : 'optional'), t('feedback' + key)),
        h(multiline ? 'textarea' : 'input', { className: multiline ? 'cb-textarea' : 'cb-input', 'aria-label': t('feedback' + key), value: form[key] || '', disabled: busy, ...(multiline ? { rows: 3 } : { type: key === 'occurredAt' ? 'datetime-local' : 'text' }), required: required.has(key), maxLength: key === 'context' || key === 'errorText' ? 16000 : key === 'steps' || key === 'actual' ? 8000 : key === 'title' ? 160 : key === 'expected' ? 4000 : 2000, onChange: e => edit(key, e.target.value) }))
      const selectedEvent = form.diagnosticId ? available?.entries?.find(x => x.id?.toLowerCase() === form.diagnosticId.toLowerCase()) : null
      const events = (available?.entries || []).slice().reverse().filter(x => x.id)
      const failures = events.filter(x => x.state === 'error' && !x.controlClass && !x.cancelled && !x.offloadImagesRequested)
      const visibleEvents = (showAllEvents || !failures.length ? events : failures).filter(x => `${x.id} ${x.model} ${x.errorCode} ${x.at ? new Date(x.at).toLocaleString() : ''}`.toLowerCase().includes(eventSearch.toLowerCase()))
      const selectEvent = entry => {
        invalidate(); setForm(old => ({ ...old, diagnosticId: entry?.id || '', ...(entry?.model ? { model: entry.model } : {}), ...(Number.isSafeInteger(entry?.at) ? { occurredAt: new Date(entry.at - new Date(entry.at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) } : {}) }))
      }
      // 缓存大日志与附件脱敏预览，避免表单每次输入都在 render 内同步执行 MB 级正则脱敏
      const localCandidatePreview = React.useMemo(
        () => localCandidate ? feedbackKit.redact(JSON.stringify(feedbackKit.logs(localCandidate.report, false), null, 2)) : '',
        [localCandidate]
      )
      const redactedAttachments = React.useMemo(
        () => attachments.map(item => feedbackKit.redact(item.text)),
        [attachments]
      )
      return h('div', { style: { display: 'grid', gap: 14, color: 'var(--cb-text)' } },
        !embedded ? h(SectionHeading, { kind: 'feedback', hint: h(Hint, { label: t('hintShow') }, t('feedbackIntro')) }, t('feedbackTitle')) : null,
        h('div', { className: 'cb-tier-legend' },
          ...['required', 'recommended', 'optional'].map(tier => h('span', { key: tier, style: { display: 'inline-flex', alignItems: 'center' } }, mark(tier), t('feedbackTier' + tier))),
          h('span', { style: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(Hint, { label: t('hintShow') }, t('feedbackRequired')), h(Chip, { tone: 'brand' }, t('feedbackRegion') + t(region)))),
        dirty ? h(Notice, null, t('feedbackDraftConfig')) : null,
        h('section', { 'aria-label': t('feedbackLogSource'), className: 'cb-fb-block' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('strong', { className: 'cb-fb-block-title' }, t('feedbackLogSource')),
            h('button', { type: 'button', disabled: busy || logLoading, className: 'cb-btn cb-btn-sm', onClick: useAutomaticLog }, t(localReport ? 'feedbackUseAuto' : 'feedbackRefresh'))),
          h('div', { role: 'status', style: { fontSize: 12.5, color: T_MUTED } }, localReport ? t('feedbackLocalActive') : logLoading ? t('feedbackAutoLoading') : available ? t('feedbackAutoReady') : t('feedbackNoLogs')),
          h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } },
              mark('optional'), t('feedbackReplaceLogs'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))),
            h('div', { className: 'cb-details-body', style: { padding: '8px 12px 12px' } },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: T_MUTED } }, h(Hint, { label: t('hintShow') }, t('feedbackLocalNote')), t('feedbackDropHint')),
              h('label', { className: 'cb-dropzone' },
                h(Icon, { kind: 'upload', size: 15 }),
                h('span', null, t('feedbackReplaceLogs')),
                h('input', { type: 'file', accept: '.json', disabled: busy, 'aria-label': t('feedbackReplaceLogs'), onChange: chooseLocalLog })),
              localCandidate ? h('div', { style: { display: 'grid', gap: 8 } },
                h(Notice, null, t('feedbackLocalPreview') + localCandidate.report.entries.length),
                h('pre', { className: 'cb-input cb-mono', style: { margin: 0, padding: '8px 10px', maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11.5 } }, localCandidatePreview),
                !localCandidate.regionVerified ? h('label', { style: rowStyle }, h('input', { type: 'checkbox', checked: localConfirmed, onChange: e => setLocalConfirmed(e.target.checked) }), t('feedbackLocalConfirm')) : null,
                h('button', { type: 'button', disabled: busy || !localCandidate.regionVerified && !localConfirmed, className: 'cb-btn cb-btn-sm cb-btn-primary', style: { justifySelf: 'start' }, onClick: useLocalLog }, t('feedbackApplyLocal'))) : null)),
          h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5, overflowWrap: 'anywhere' } },
              mark('recommended'), t('feedbackEvent'), ' · ', selectedEvent ? `${selectedEvent.model || '?'} / ${selectedEvent.errorCode || selectedEvent.state}` : t('feedbackEventNone'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))),
            h('div', { className: 'cb-details-body', style: { padding: '8px 12px 12px' } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('input', { type: 'search', className: 'cb-input', value: eventSearch, 'aria-label': t('feedbackEventSearch'), placeholder: t('feedbackEventSearch'), onChange: e => setEventSearch(e.target.value), style: { flex: '1 1 180px', minHeight: 28, fontSize: 12 } }),
                h('label', { style: { ...rowStyle, fontSize: 12 } }, h('input', { type: 'checkbox', checked: showAllEvents, onChange: e => setShowAllEvents(e.target.checked) }), t('feedbackShowAll')),
                h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => selectEvent(null) }, t('feedbackEventNone'))),
              h('ul', { 'aria-label': t('feedbackEvent'), style: { margin: 0, padding: 0, listStyle: 'none', maxHeight: 260, overflowY: 'auto', border: '1px solid var(--cb-border)', borderRadius: 6, background: 'var(--cb-bg-surface)', color: T_TEXT } },
                ...visibleEvents.map(entry => h('li', { key: entry.id }, h('button', { type: 'button', disabled: busy, 'aria-pressed': selectedEvent?.id === entry.id, onClick: () => selectEvent(entry), style: { borderRadius: 0, border: 'none', borderBottom: '1px solid var(--cb-border-subtle)', padding: '7px 10px', width: '100%', textAlign: 'left', display: 'grid', gap: 2, whiteSpace: 'normal', overflowWrap: 'anywhere', cursor: 'pointer', color: T_TEXT, background: selectedEvent?.id === entry.id ? 'var(--cb-brand-soft)' : 'transparent' } },
                  h('span', { style: { fontSize: 12.5 } }, `${entry.at ? new Date(entry.at).toLocaleString() : '?'} · ${entry.model || '?'} · ${entry.errorCode || entry.state}`), h('code', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } }, entry.id)))),
                !visibleEvents.length ? h('li', { style: { padding: 12, color: T_MUTED, fontSize: 12 } }, t('feedbackNoEvents')) : null))),
          logTools ? h('details', { className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, mark('optional'), t('feedbackLogTools'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('div', { className: 'cb-details-body' }, h(Hint, { label: t('hintShow') }, t('feedbackLogToolsNote')), logTools)) : null),
        h('div', { className: 'cb-fb-block' },
          h('h4', { className: 'cb-fb-block-title', style: { display: 'inline-flex', alignItems: 'center' } }, mark('required'), t('feedbackTierrequired')),
          field('title'),
          field('actual', true),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { className: 'cb-form-label', style: { color: T_TEXT } }, mark('required'), t('feedbackScreenshots'), h(Hint, { label: t('hintShow') }, [t('feedbackScreenshotNote'), t('feedbackPrivacy')].join(' '))),
            h('label', { className: 'cb-dropzone' },
              h(Icon, { kind: 'upload', size: 15 }),
              h('span', null, t('feedbackDropHint')),
              h('input', { type: 'file', multiple: true, required: true, accept: 'image/png,image/jpeg,image/webp', disabled: busy, onChange: choosePictures, 'aria-label': t('feedbackScreenshots') }))),
          pictures.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 } }, ...pictures.map((item, i) => h('div', { key: item.url, className: 'cb-card', style: { padding: 10, display: 'grid', gap: 8 } }, h('a', { href: item.url, target: '_blank', rel: 'noopener noreferrer' }, h('img', { src: item.url, alt: translate(t, 'feedbackScreenshotAlt', { index: i + 1 }), style: { width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 4 } })), h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', onClick: () => { invalidate(); setPictures(old => old.filter(x => x !== item)); URL.revokeObjectURL(item.url); urls.current.delete(item.url) } }, t('feedbackRemove'))))) : null),
        h('details', { className: 'cb-details-card' },
          h('summary', { className: 'cb-details-summary' }, mark('recommended'), t('feedbackTierrecommended'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body', style: { paddingTop: 10, gap: 12 } }, ...['steps', 'expected', 'errorText', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'tool', 'context', 'frequency'].map(key => field(key, ['steps', 'expected', 'errorText', 'tool', 'context'].includes(key))))),
        h('details', { className: 'cb-details-card' },
          h('summary', { className: 'cb-details-summary' }, mark('optional'), t('feedbackTieroptional'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body', style: { paddingTop: 10, gap: 12 } },
            ...['missingReason', 'network', 'workaround'].map(key => field(key, true)),
            h('div', { style: { display: 'grid', gap: 6 } },
              h('div', { style: { ...rowStyle, gap: 6 } }, mark('optional'), h('span', { style: { fontSize: 12.5, fontWeight: 500 } }, t('feedbackAttachments')), h(Hint, { label: t('hintShow') }, t('feedbackAttachmentNote'))),
              h('label', { className: 'cb-dropzone' },
                h(Icon, { kind: 'upload', size: 15 }),
                h('span', null, t('feedbackDropHint')),
                h('input', { type: 'file', multiple: true, accept: '.txt,.md,.json,.log', disabled: busy, onChange: chooseAttachments, 'aria-label': t('feedbackAttachments') }))),
            ...attachments.map((item, i) => h('div', { key: item.id || `att-${i}`, className: 'cb-card', style: { padding: '8px 12px', display: 'grid', gap: 8 } }, h('details', null, h('summary', { style: { cursor: 'pointer', fontSize: 12.5, fontWeight: 500 } }, `context-${i + 1}.txt`), h('pre', { className: 'cb-input cb-mono', style: { margin: '8px 0 0', padding: '8px 10px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 220, overflow: 'auto', fontSize: 11.5 } }, redactedAttachments[i] ?? '')), h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', style: { justifySelf: 'start' }, onClick: () => { invalidate(); setAttachments(old => old.filter((_, j) => j !== i)) } }, t('feedbackRemove')))),
            h('div', { style: { ...rowStyle, gap: 6 } }, mark('optional'), h('label', { style: rowStyle }, h('input', { type: 'checkbox', checked: detailed, disabled: busy, onChange: e => { invalidate(); setDetailed(e.target.checked) } }), t('feedbackDetail')), h(Hint, { label: t('hintShow') }, t('feedbackDetailNote'))))),
        h('div', { className: 'cb-fb-block' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('h4', { className: 'cb-fb-block-title' }, t('feedbackReviewStep')),
            h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-primary', onClick: prepare }, t(busy ? 'feedbackBusy' : 'feedbackPrepare'))),
          message ? h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: 12.5, color: T_MUTED, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, message) : null),
        prepared ? h('section', { 'aria-label': t('feedbackPreview'), className: 'cb-section' },
          h('h4', { className: 'cb-fb-block-title' }, t('feedbackPreview')),
          h(Notice, null, t('feedbackPreviewNote')),
          h('h4', { className: 'cb-fb-block-title' }, t('feedbackGaps')),
          h('ul', { style: { margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 4 } }, ...prepared.gaps.map((gap, i) => h('li', { key: i, style: { overflowWrap: 'anywhere' } }, gap))),
          h('details', { open: true, className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, t('feedbackFileList'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('ul', { style: { margin: 0, padding: '8px 16px 12px 28px', display: 'grid', gap: 4 } }, ...prepared.manifest.files.map(file => h('li', { key: file.path, className: 'cb-mono', style: { overflowWrap: 'anywhere', fontSize: 11.5 } }, translate(t, 'feedbackFileItem', { path: file.path, bytes: file.bytes, sha: file.sha256 }))))),
          ...prepared.files.filter(file => typeof file.data === 'string').map(file => h('details', { key: file.name, className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, file.name, h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('pre', { className: 'cb-input cb-mono', style: { margin: '0 12px 12px', padding: '8px 10px', width: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxHeight: 320, fontSize: 11.5 } }, file.data))),
          h('label', { style: { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5 } }, h('input', { type: 'checkbox', checked: consent, disabled: busy, onChange: e => setConsent(e.target.checked) }), t('feedbackConsent')),
          h('button', { type: 'button', disabled: busy || !consent, className: 'cb-btn cb-btn-primary', style: { justifySelf: 'start' }, onClick: download }, t('feedbackDownload'))) : null)
    }

