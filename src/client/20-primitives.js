    function Skeleton({ height = 16, width = '100%', style }) {
      return h('div', { 'aria-hidden': true, className: 'cb-skeleton', style: { height, width, ...style } })
    }
    function EmptyState({ icon = 'models', title, actionLabel, onAction }) {
      return h('div', { className: 'cb-empty' },
        h('span', { style: { display: 'inline-flex', opacity: .55 } }, h(Icon, { kind: icon, size: 20 })),
        h('span', { style: { fontSize: 12.5 } }, title),
        actionLabel && onAction ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: onAction }, actionLabel) : null)
    }
    // 复用功能开关行组件：收敛连接配置页的开关行结构
    function SwitchRow({ title, subtitle, hint, checked, disabled, switchLabel, onChange }) {
      return h('div', { className: 'cb-switch-row' },
        h('div', { style: switchTextStyle },
          h('strong', { style: switchTitleStyle }, title),
          h('span', { style: switchSubStyle }, subtitle)),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 } },
          hint ?? null,
          h(Switch, { checked, disabled, label: switchLabel ?? title, onChange })))
    }
    // 复用账号内联重命名表单组件：收敛当前账号卡与列表行的两份重复实现
    function InlineRename({ value, onChange, onSave, onCancel, placeholder, ariaLabel, saveLabel, cancelLabel, disabled, compact = false }) {
      const btnCls = compact ? 'cb-btn cb-btn-sm' : 'cb-btn'
      return h(React.Fragment, null,
        h('input', {
          type: 'text',
          className: 'cb-input',
          autoFocus: true,
          maxLength: 40,
          'aria-label': ariaLabel,
          value,
          onChange: (e) => onChange(e.target.value),
          onKeyDown: (e) => {
            if (e.key === 'Enter') { e.preventDefault(); if (!disabled && value.trim()) onSave() }
            else if (e.key === 'Escape') onCancel()
          },
          placeholder,
          style: { width: 136, minHeight: compact ? 26 : 30, padding: '3px 8px', fontSize: 12 }
        }),
        h('button', { type: 'button', className: `${btnCls} cb-btn-primary`, disabled: disabled || !value.trim(), onClick: onSave }, saveLabel),
        h('button', { type: 'button', className: `${btnCls} cb-btn-ghost`, onClick: onCancel }, cancelLabel))
    }
    const Chip = React.memo(function Chip({ tone = 'plain', dot = false, children }) {
      const safeTone = ['ok', 'warn', 'danger', 'brand', 'plain'].includes(tone) ? tone : 'plain'
      return h('span', { className: `cb-chip cb-chip-${safeTone}` },
        dot ? h('span', { className: 'cb-chip-dot', 'aria-hidden': true }) : null,
        children)
    })
    function AvatarBadge({ name = '', tone = 'brand', small = false }) {
      const glyph = String(name || '?').trim().slice(0, 1).toUpperCase() || '?'
      const cls = `cb-avatar${small ? ' cb-avatar-sm' : ''}${tone === 'ok' ? ' cb-avatar-ok' : tone === 'warn' ? ' cb-avatar-warn' : ''}`
      return h('span', { className: cls, 'aria-hidden': true }, glyph)
    }
    function Chevron({ size = 12 }) {
      return h('span', { className: 'cb-chevron cb-caret', 'aria-hidden': true }, h(Icon, { kind: 'chevron', size }))
    }
    // iOS-style switch. The native checkbox stays inside so aria labels, keyboard
    // focus and render-tree assertions all keep working exactly as before.
    function Switch({ checked, disabled, onChange, label }) {
      const [focused, setFocused] = React.useState(false)
      return h('label', { style: { position: 'relative', display: 'inline-flex', width: 34, height: 20, flex: '0 0 auto', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? .45 : 1 } },
        h('input', {
          type: 'checkbox', checked: checked === true, disabled: disabled === true, 'aria-label': label,
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
          onChange: (event) => onChange(event.target.checked),
          style: { position: 'absolute', inset: 0, width: '100%', height: '100%', margin: 0, opacity: 0, cursor: 'inherit' }
        }),
        h('i', { style: { position: 'absolute', inset: 0, boxSizing: 'border-box', borderRadius: 999, border: `1px solid ${checked === true ? 'var(--cb-brand)' : 'var(--cb-border-strong)'}`, background: checked === true ? 'var(--cb-brand)' : 'var(--cb-bg-well)', transition: 'background .14s ease-out, border-color .14s ease-out', outline: focused ? '2px solid var(--cb-brand)' : 'none', outlineOffset: 2 } }),
        h('i', { style: { position: 'absolute', top: 3, left: 3, boxSizing: 'border-box', width: 14, height: 14, borderRadius: '50%', background: '#fff', border: '1px solid var(--cb-border-strong)', boxShadow: '0 1px 2px rgba(0,0,0,.18)', transform: checked === true ? 'translateX(14px)' : 'translateX(0)', transition: 'transform .14s ease-out' } }))
    }
    function Notice({ children }) {
      return h('p', { style: { margin: 0, color: 'var(--dsw-alias-label-secondary, inherit)', lineHeight: 1.5 } }, children)
    }
    // Long rule/background explanations used to be laid out as body text, which
    // buried the controls. They now sit behind a small inline info glyph placed
    // next to its own heading or switch: hover opens it, clicking pins it. The
    // body stays mounted and only `display` and `aria-expanded` flip, so
    // assistive technology and render-tree assertions still see the text, and a
    // touch device without hover can still open it by tapping.
    function Hint({ label, children }) {
      const [pinned, setPinned] = React.useState(false)
      const [hover, setHover] = React.useState(false)
      const [placement, setPlacement] = React.useState({ left: 12, top: 12, width: 320 })
      const anchor = React.useRef(null)
      const popoverRef = React.useRef(null)
      const leaveTimerRef = React.useRef(null)
      const hintId = typeof React.useId === 'function' ? React.useId() : undefined
      const open = pinned || hover
      React.useEffect(() => () => {
        if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
      }, [])
      const openHover = () => {
        if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
        setHover(true)
      }
      const closeHover = () => {
        if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current)
        leaveTimerRef.current = setTimeout(() => { leaveTimerRef.current = null; setHover(false) }, 120)
      }
      const measure = () => {
        const box = anchor.current?.getBoundingClientRect?.()
        const vw = Number(globalThis.innerWidth) || 1024
        const vh = Number(globalThis.innerHeight) || 768
        const width = Math.min(320, Math.max(200, vw - 24))
        const popHeight = Math.max(80, Number(popoverRef.current?.offsetHeight) || 160)
        if (!box) return { left: 12, top: 12, width }
        const left = Math.max(12, Math.min(Math.round(box.left), vw - width - 12))
        const below = Math.round(box.bottom) + 6
        const fits = below + popHeight + 12 <= vh
        return { left, top: fits ? below : Math.max(12, Math.round(box.top) - popHeight - 6), width }
      }
      const useIsoLayoutEffect = typeof document !== 'undefined' ? React.useLayoutEffect : React.useEffect
      useIsoLayoutEffect(() => { if (open) setPlacement(measure()) }, [open])
      React.useEffect(() => {
        if (!open || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return
        const update = () => setPlacement(measure())
        window.addEventListener('resize', update, { passive: true })
        window.addEventListener('scroll', update, { capture: true, passive: true })
        return () => {
          window.removeEventListener('resize', update)
          window.removeEventListener('scroll', update, { capture: true })
        }
      }, [open])
      React.useEffect(() => {
        if (!open || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
        // 无障碍可关闭浮层规范：无论是点击固定还是键盘聚焦/悬停展开，均支持按 Escape 关闭提示浮层
        const onKey = (e) => { if (e.key === 'Escape') { setPinned(false); setHover(false) } }
        const onDown = (e) => { if (pinned && anchor.current && !anchor.current.contains?.(e.target)) setPinned(false) }
        document.addEventListener('keydown', onKey)
        if (pinned) document.addEventListener('pointerdown', onDown)
        return () => {
          document.removeEventListener('keydown', onKey)
          if (pinned) document.removeEventListener('pointerdown', onDown)
        }
      }, [open, pinned])
      return h('span', {
        ref: anchor,
        style: { display: 'inline-flex', alignItems: 'center', position: 'relative', verticalAlign: 'middle' },
        onMouseEnter: openHover,
        onMouseLeave: closeHover
      },
        h('button', {
          type: 'button',
          className: 'cb-hint-btn',
          onClick: (e) => {
            e.preventDefault(); e.stopPropagation(); setPinned((value) => !value)
            if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
            setHover(false)
          },
          onFocus: openHover,
          onBlur: () => {
            if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null }
            setHover(false)
          },
          'aria-expanded': open ? 'true' : 'false',
          ...(hintId ? { 'aria-controls': hintId } : {}),
          'aria-label': label,
          title: label,
          // 柔和圆形信息图标：默认低调灰阶，悬停或固定展开时显现柔和底色与描边。
          style: { fontSize: 11, fontWeight: 600 }
        }, h(Icon, { kind: 'info', size: 13 })),
        h('div', {
          ref: popoverRef,
          ...(hintId ? { id: hintId } : {}),
          role: 'tooltip',
          style: { display: open ? 'block' : 'none', position: 'fixed', left: placement.left, top: placement.top,
            zIndex: 9999, width: placement.width, maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', padding: '10px 12px', borderRadius: 10,
            border: '1px solid var(--cb-border-strong)', background: 'var(--cb-bg-elevated)', color: 'var(--cb-text)',
            boxShadow: 'var(--cb-shadow-float)', fontSize: 12, lineHeight: 1.55 }
        }, h(Notice, null, children)))
    }

    const iconPaths = {
      brand: 'M8 9l3 3-3 3m5 0h3M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
      connection: 'M8 3v4m8-4v4M6 7h12v3a6 6 0 0 1-12 0V7m6 9v5',
      models: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
      accounts: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 .13a4 4 0 0 1 0 7.75',
      usage: 'M4 20h16M7 16V9m5 7V4m5 12v-5',
      feedback: 'M21 11a8 8 0 0 1-8 8H7l-4 3V9a7 7 0 0 1 7-7h3a8 8 0 0 1 8 9ZM8 8h8M8 12h5',
      diagnostics: 'M8 3h8l4 4v14H4V3h4m8 0v5h4M8 12h8m-8 4h5',
      logs: 'M4 6h16M4 12h10M4 18h7',
      help: 'M12 17h.01M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
      chevron: 'm9 6 6 6-6 6',
      info: 'M12 16v-4m0-4h.01M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20',
      check: 'M20 6 9 17l-5-5',
      alert: 'M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z',
      upload: 'M12 16V4m0 0-4 4m4-4 4 4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2'
    }
    // ---- 3. view components ----
    function Icon({ kind = 'connection', size = 18 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false }, h('path', { d: iconPaths[kind] || iconPaths.connection }))
    }
    // 统一外链安全组件：强制校验 https:// 协议并附带 noopener noreferrer，拦截 javascript:/data: 等危险协议
    function SafeExternalLink({ href, style, className, children }) {
      if (typeof href !== 'string' || !/^https:\/\//iu.test(href.trim())) {
        return h('span', { style, className }, children)
      }
      return h('a', { href: href.trim(), target: '_blank', rel: 'noopener noreferrer', style, className: className || 'cb-link' }, children)
    }
    function SectionHeading({ kind, children, hint, actions }) {
      return h('h3', { className: 'cb-card-hd' },
        h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind, size: 14 })), children, hint ?? null,
        actions ? h('span', { className: 'cb-card-hd-actions', style: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 8 } }, actions) : null)
    }
    function SettingsSection({ active, group, children, style, className, ...props }) {
      return h('section', { ...props, className: className || 'cb-section', hidden: active !== group, 'data-settings-group': group, style: { ...style, ...(active !== group ? { display: 'none' } : {}) } }, children)
    }
    function SettingsDetails({ active, group, ...props }) {
      return h('div', { hidden: active !== group, style: { display: active === group ? 'block' : 'none', minWidth: 0 } }, h('details', props))
    }
    function SettingsLauncher({ t, openPage, view }) {
      useScopedStyles()
      if (view === 'summary') return t('intro')
      return h('div', { className: 'cb-ui cb-card', style: { ...rowStyle, margin: 16, padding: '12px 14px', justifyContent: 'space-between' } },
        h('div', { style: { ...rowStyle, gap: 8 } },
          h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind: 'brand', size: 14 })),
          h('span', { style: { fontWeight: 500 } }, t('sidebarEntry')),
          h(Hint, { label: t('hintShow') }, t('pageEntryHint'))),
        h('button', { type: 'button', className: 'cb-btn cb-btn-primary cb-btn-sm', onClick: openPage }, t('openPage')))
    }

    function Segmented({ options, value, onChange, disabled, ariaLabel }) {
      return h('div', { role: 'group', 'aria-label': ariaLabel, className: 'cb-seg' },
        ...options.map((opt) => {
          const on = opt.value === value
          return h('button', {
            key: opt.value,
            type: 'button',
            className: opt.dotColor ? 'cb-seg-btn cb-seg-has-dot' : 'cb-seg-btn',
            style: opt.dotColor ? { '--cb-seg-dot': opt.dotColor } : undefined,
            disabled: disabled || opt.disabled,
            'aria-pressed': on,
            onClick: () => onChange(opt.value)
          }, opt.label)
        }))
    }
    const LogTimelineEntry = React.memo(function LogTimelineEntry({ entry, t, formatTime, guidance, onCopyNotice, onCopyFail }) {
      const [expanded, setExpanded] = React.useState(false)
      const rawJson = React.useMemo(() => expanded ? JSON.stringify(entry, null, 2) : '', [expanded, entry])
      const dotColor = entry.controlClass ? T_MUTED : entry.state === 'error' ? T_DANGER : T_OK
      return h('details', {
        className: 'cb-log-entry',
        onToggle: (e) => setExpanded(Boolean(e.currentTarget?.open))
      },
        h('summary', { className: 'cb-log-summary' },
          h('span', { style: { width: 7, height: 7, borderRadius: '50%', background: dotColor, justifySelf: 'center' } }),
          h('span', { className: 'cb-num cb-log-col-hide-sm', style: { color: T_MUTED, fontSize: 11.5, whiteSpace: 'nowrap' } }, entry.at ? formatTime(entry.at) : '—'),
          h('code', { className: 'cb-mono', style: { fontSize: 12, color: T_TEXT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.model || t('unknown')),
          h('span', { className: 'cb-num cb-log-col-hide-sm', style: { color: T_MUTED, fontSize: 12, textAlign: 'right' } }, entry.durationMs !== undefined ? `${entry.durationMs}ms` : '—'),
          h('span', { className: 'cb-num cb-log-col-hide-sm', style: { color: T_MUTED, fontSize: 11.5, textAlign: 'right', whiteSpace: 'nowrap' } },
            (entry.inputTokens !== undefined || entry.outputTokens !== undefined)
              ? translate(t, 'usageTokensPair', { input: entry.inputTokens ?? 0, output: entry.outputTokens ?? 0 })
              : '—'),
          entry.controlClass === 'cancelled'
            ? h(Chip, { tone: 'plain' }, t('logCancelledChip'))
            : entry.errorCode
              ? h(Chip, { tone: 'warn', dot: true }, entry.errorCode)
              : h(Chip, { tone: 'ok', dot: true }, 'OK'),
          h(Chevron, { size: 12 })),
        expanded ? h('div', { className: 'cb-log-detail' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
            entry.errorCode && entry.controlClass !== 'cancelled' && guidance(entry.errorCode)
              ? h('span', { style: { fontSize: 12, color: T_MUTED, flex: 1, minWidth: 160 } }, guidance(entry.errorCode))
              : h('span', { style: { flex: 1 } }),
            h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: async () => { try { await copyText(rawJson); onCopyNotice() } catch { onCopyFail() } } }, t('logCopyEntry'))),
          h('pre', { className: 'cb-input cb-mono', style: { margin: 0, maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11.5, padding: '8px 10px' } }, rawJson)) : null)
    })
