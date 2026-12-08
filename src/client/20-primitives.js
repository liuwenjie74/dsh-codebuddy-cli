    function Skeleton({ height = 16, width = '100%', style }) {
      return h('div', { 'aria-hidden': true, className: 'cb-skeleton', style: { height, width, ...style } })
    }
    function EmptyState({ icon = 'models', title, actionLabel, onAction }) {
      return h('div', { style: { display: 'grid', justifyItems: 'center', gap: 8, padding: '24px 16px', textAlign: 'center', color: T_MUTED } },
        h('span', { style: { display: 'inline-flex', opacity: .55 } }, h(Icon, { kind: icon, size: 18 })),
        h('span', { style: { fontSize: 12.5 } }, title),
        actionLabel && onAction ? h('button', { type: 'button', style: buttonStyle, onClick: onAction }, actionLabel) : null)
    }
    // 复用功能开关行组件：收敛连接配置页的 8 组重复开关结构（hint 接收 Hint 节点，与 SectionHeading 保持一致）
    function SwitchRow({ title, subtitle, hint, checked, disabled, switchLabel, onChange }) {
      return h('div', { style: switchRowStyle },
        h('div', { style: switchTextStyle },
          h('strong', { style: switchTitleStyle }, title),
          h('span', { style: switchSubStyle }, subtitle)),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 } },
          hint ?? null,
          h(Switch, { checked, disabled, label: switchLabel ?? title, onChange })))
    }
    // 复用账号内联重命名表单组件：收敛当前账号卡与列表行的两份重复实现
    function InlineRename({ value, onChange, onSave, onCancel, placeholder, ariaLabel, saveLabel, cancelLabel, disabled, compact = false }) {
      const btnStyle = compact ? { ...buttonStyle, padding: '3px 8px', fontSize: 12 } : buttonStyle
      return h(React.Fragment, null,
        h('input', {
          type: 'text',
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
          style: { ...inputStyle(), width: 130, padding: compact ? '3px 8px' : '4px 8px', fontSize: 12 }
        }),
        h('button', { type: 'button', style: btnStyle, disabled: disabled || !value.trim(), onClick: onSave }, saveLabel),
        h('button', { type: 'button', style: btnStyle, onClick: onCancel }, cancelLabel))
    }
    const Chip = React.memo(function Chip({ tone = 'plain', children }) {
      return h('span', { style: { ...chipBase, ...(chipTones[tone] ?? {}) } }, children)
    })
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
        h('i', { style: { position: 'absolute', inset: 0, borderRadius: 999, background: checked === true ? T_BRAND : 'rgba(128,128,128,.30)', transition: 'background .14s ease-out', outline: focused ? `2px solid ${T_BRAND}` : 'none', outlineOffset: 2 } }),
        h('i', { style: { position: 'absolute', top: 3, left: 3, width: 14, height: 14, borderRadius: '50%', background: '#fff', boxShadow: '0 1px 2px rgba(0,0,0,.18)', transform: checked === true ? 'translateX(14px)' : 'translateX(0)', transition: 'transform .14s ease-out' } }))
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
      const open = pinned || hover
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
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false)
      },
        h('button', {
          type: 'button',
          className: 'cb-hint-btn',
          onClick: (e) => { e.preventDefault(); e.stopPropagation(); setPinned((value) => !value) },
          onFocus: () => setHover(true),
          onBlur: () => setHover(false),
          'aria-expanded': open ? 'true' : 'false',
          'aria-label': label,
          title: label,
          // 克制的弱化信息图标：默认无边框、低调灰阶，仅在悬停或固定展开时显现淡灰底。
          style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 16, height: 16, padding: 0,
            border: `1px solid ${open ? T_LINE_STRONG : 'transparent'}`, borderRadius: 4, background: open ? T_SOFT : 'transparent',
            color: open ? T_TEXT : T_MUTED, fontSize: 11, fontWeight: 600, cursor: 'pointer', lineHeight: 0 }
        }, 'i'),
        h('div', { ref: popoverRef, style: { display: open ? 'block' : 'none', position: 'fixed', left: placement.left, top: placement.top,
          zIndex: 9999, width: placement.width, maxWidth: 'calc(100vw - 24px)', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8,
          border: `1px solid ${T_LINE_STRONG}`, background: 'Canvas', color: 'CanvasText',
          boxShadow: '0 6px 20px rgba(0,0,0,.18)', fontSize: 12, lineHeight: 1.5 } }, h(Notice, null, children)))
    }

    const groups = ['connection', 'models', 'accounts', 'usage', 'logs']
    const iconPaths = {
      connection: 'M8 3v4m8-4v4M6 7h12v3a6 6 0 0 1-12 0V7m6 9v5',
      models: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
      accounts: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 .13a4 4 0 0 1 0 7.75',
      usage: 'M4 20h16M7 16V9m5 7V4m5 12v-5',
      feedback: 'M21 11a8 8 0 0 1-8 8H7l-4 3V9a7 7 0 0 1 7-7h3a8 8 0 0 1 8 9ZM8 8h8M8 12h5',
      diagnostics: 'M8 3h8l4 4v14H4V3h4m8 0v5h4M8 12h8m-8 4h5',
      logs: 'M4 6h16M4 12h10M4 18h7',
      help: 'M12 17h.01M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20'
    }
    // ---- 3. view components ----
    function Icon({ kind = 'connection', size = 18 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: false }, h('path', { d: iconPaths[kind] }))
    }
    // 统一外链安全组件：强制校验 https:// 协议并附带 noopener noreferrer，拦截 javascript:/data: 等危险协议
    function SafeExternalLink({ href, style, children }) {
      if (typeof href !== 'string' || !/^https:\/\//iu.test(href.trim())) {
        return h('span', { style }, children)
      }
      return h('a', { href: href.trim(), target: '_blank', rel: 'noopener noreferrer', style }, children)
    }
    // `hint` is an inline explanation glyph rendered on the same line as the
    // heading title. Explanations must never occupy a line of their own -- a
    // lone icon floating in a grid row is exactly what looked broken before --
    // so every section-level note is passed in here instead of as a sibling.
    function SectionHeading({ kind, children, hint, actions }) {
      // 区块顶栏：紧贴卡片内边距绘制 1px 底线，图标弱化处理，操作组右对齐。
      return h('h3', { style: { margin: '-16px -16px 0', padding: '11px 16px', display: 'flex', alignItems: 'center', gap: 7, fontSize: 13.5, fontWeight: 600, letterSpacing: '-.01em', color: T_TEXT, borderBottom: `1px solid ${T_LINE}`, flexWrap: 'wrap' } },
        h('span', { style: { display: 'inline-flex', opacity: .72 } }, h(Icon, { kind, size: 14 })), children, hint ?? null,
        actions ? h('span', { style: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 } }, actions) : null)
    }
    function SettingsSection({ active, group, children, style, ...props }) {
      return h('section', { ...props, hidden: active !== group, 'data-settings-group': group, style: { ...style, minWidth: 0, ...(active !== group ? { display: 'none' } : {}) } }, children)
    }
    function SettingsDetails({ active, group, ...props }) {
      return h('div', { hidden: active !== group, style: { display: active === group ? 'block' : 'none', minWidth: 0 } }, h('details', props))
    }
    function SettingsLauncher({ t, openPage, view }) {
      useScopedStyles()
      if (view === 'summary') return t('intro')
      return h('div', { className: 'cb-ui', style: { ...rowStyle, margin: 16, padding: 12, border: `1px solid ${T_LINE}`, borderRadius: 8 } }, h(Hint, { label: t('hintShow') }, t('pageEntryHint')),
        h('button', { type: 'button', style: buttonStyle, onClick: openPage }, t('openPage')))
    }

    function Segmented({ options, value, onChange, disabled, ariaLabel }) {
      return h('div', { role: 'group', 'aria-label': ariaLabel, style: { display: 'inline-flex', alignItems: 'center', background: T_SUBTLE, border: `1px solid ${T_LINE}`, borderRadius: 6, padding: 2, gap: 2, flexWrap: 'wrap' } },
        ...options.map((opt) => {
          const on = opt.value === value
          return h('button', {
            key: opt.value,
            type: 'button',
            className: 'cb-seg-btn',
            disabled: disabled || opt.disabled,
            'aria-pressed': on,
            onClick: () => onChange(opt.value),
            style: {
              border: `1px solid ${on ? T_LINE_STRONG : 'transparent'}`,
              background: on ? 'var(--dsw-alias-background-primary, Canvas)' : 'transparent',
              color: on ? T_TEXT : T_MUTED,
              padding: '3px 10px',
              borderRadius: 4,
              cursor: (disabled || opt.disabled) ? 'not-allowed' : 'pointer',
              font: 'inherit',
              fontSize: 12,
              fontWeight: on ? 600 : 400,
              whiteSpace: 'nowrap',
              opacity: (disabled || opt.disabled) ? .45 : 1
            }
          }, opt.label)
        }))
    }
    const LogTimelineEntry = React.memo(function LogTimelineEntry({ entry, t, formatTime, guidance, inputStyle, buttonStyle, onCopyNotice, onCopyFail }) {
      const [expanded, setExpanded] = React.useState(false)
      const rawJson = React.useMemo(() => expanded ? JSON.stringify(entry, null, 2) : '', [expanded, entry])
      return h('details', {
        onToggle: (e) => setExpanded(Boolean(e.currentTarget?.open)),
        style: { border: `1px solid ${T_LINE}`, borderRadius: 6, padding: '7px 11px', background: 'transparent' }
      },
        h('summary', { style: { cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12.5, listStyle: 'none' } },
          h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: entry.controlClass ? T_MUTED : entry.state === 'error' ? T_DANGER : T_OK, flex: '0 0 auto' } }),
          h('span', { style: { color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, entry.at ? formatTime(entry.at) : '—'),
          h('code', { style: { fontSize: 12, color: T_TEXT } }, entry.model || t('unknown')),
          entry.durationMs !== undefined ? h('span', { style: { color: T_MUTED, fontVariantNumeric: 'tabular-nums' } }, `${entry.durationMs}ms`) : null,
          h('span', { style: { flex: 1, minWidth: 4 } }),
          (entry.inputTokens !== undefined || entry.outputTokens !== undefined)
            ? h('span', { style: { color: T_MUTED, fontSize: 12, fontVariantNumeric: 'tabular-nums' } }, translate(t, 'usageTokensPair', { input: entry.inputTokens ?? 0, output: entry.outputTokens ?? 0 }))
            : null,
          entry.controlClass === 'cancelled' ? h(Chip, { tone: 'plain' }, t('logCancelledChip')) : entry.errorCode ? h(Chip, { tone: 'warn' }, entry.errorCode) : h(Chip, { tone: 'ok' }, 'OK'),
          h('span', { 'aria-hidden': true, style: { fontSize: 10, color: T_MUTED } }, expanded ? '▼' : '▶')),
        expanded ? h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 8 } },
          entry.errorCode && entry.controlClass !== 'cancelled' && guidance(entry.errorCode)
            ? h('span', { style: { fontSize: 12, color: T_MUTED, flex: 1, minWidth: 160 } }, guidance(entry.errorCode))
            : h('span', { style: { flex: 1 } }),
          h('button', { type: 'button', style: { ...buttonStyle, padding: '2px 8px', fontSize: 11.5 }, onClick: async () => { try { await navigator.clipboard.writeText(rawJson); onCopyNotice() } catch { onCopyFail() } } }, t('logCopyEntry'))) : null,
        expanded ? h('pre', { style: { ...inputStyle(), marginTop: 6, maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11.5 } }, rawJson) : null)
    })
