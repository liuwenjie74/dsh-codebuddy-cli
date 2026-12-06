    // ---- 2. browser-side helpers (no imports: the bundle stays self-contained) ----
    function useFormSnapshot(form) {
      // 稳定订阅与快照回调引用，防止每次重渲染导致 useSyncExternalStore 反复退订重订
      const subscribe = React.useCallback(
        (listener) => typeof form?.subscribe === 'function' ? form.subscribe(listener) : () => {},
        [form]
      )
      const getSnapshot = React.useCallback(
        () => typeof form?.getSnapshot === 'function' ? form.getSnapshot() : form?.state,
        [form]
      )
      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
    }
    function translate(t, key, values = {}) {
      return t(key).replace(/\{(\w+)\}/gu, (_, name) => String(values[name] ?? ''))
    }
    function formatTime(value) {
      try { return new Date(value).toLocaleString() } catch { return String(value) }
    }
    function isStatus(value) {
      return !!value && typeof value === 'object' && typeof value.activeCalls === 'number'
        && !!value.usage && typeof value.usage.calls === 'number' && !!value.cliCheck && typeof value.cliCheck.state === 'string'
    }
    // ---- design tokens ------------------------------------------------------
    // 克制的双主题中性灰阶 + 单一主强调色体系：
    // 优先绑定 DSH 宿主主题 Token，并用低透明中性灰做安全回退，保证亮/暗模式一致清晰。
    const T_TEXT = 'var(--dsw-alias-label-primary, inherit)'
    const T_MUTED = 'var(--dsw-alias-label-secondary, #71717a)'
    const T_LINE = 'var(--dsw-alias-border-primary, rgba(128,128,128,.22))'
    const T_LINE_STRONG = 'var(--dsw-alias-border-primary, rgba(128,128,128,.34))'
    const T_SUBTLE = 'rgba(128,128,128,.06)'
    const T_SOFT = 'rgba(128,128,128,.10)'
    // 单一主强调色与宿主 --dsw-alias-brand-primary 解耦：
    // DSH 暗色主题下该宿主变量为纯白 #fff，直接绑定会导致主按钮白底白字、Switch 白轨白钮及趋势图全白。
    const T_BRAND = '#2563eb'
    const T_ACCENT = '#3b82f6'
    const T_OK = 'var(--dsw-alias-status-success, #16a34a)'
    const T_WARN = 'var(--dsw-alias-status-warning, #d97706)'
    const T_DANGER = 'var(--dsw-alias-status-danger, #dc2626)'
    // 区块容器采用克制的 1px 细边框与极微弱明暗差区分层级，遵循宿主亮/暗主题。
    const cardStyle = () => ({ background: 'var(--dsw-alias-background-primary, transparent)', border: `1px solid ${T_LINE}`, borderRadius: 8, margin: '0 0 12px', overflow: 'hidden' })
    const sectionStyle = () => ({ ...cardStyle(), margin: 0, padding: 16, display: 'grid', gap: 12 })
    const inputStyle = () => ({ width: '100%', boxSizing: 'border-box', padding: '6px 10px', borderRadius: 6, border: `1px solid ${T_LINE_STRONG}`, background: T_SUBTLE, color: 'inherit', fontSize: 13 })
    const rowStyle = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }
    const buttonStyle = { padding: '6px 11px', borderRadius: 6, border: `1px solid ${T_LINE_STRONG}`, color: 'inherit', cursor: 'pointer', font: 'inherit', fontSize: 12.5, fontWeight: 500, lineHeight: 1.3 }
    const fieldRowStyle = { display: 'flex', flexWrap: 'wrap', gap: '6px 12px', padding: '9px 0', alignItems: 'center', borderTop: `1px solid ${T_LINE}` }
    const fieldLabelStyle = { color: T_MUTED, fontSize: 12.5, flex: '0 1 168px', minWidth: 110 }
    const fieldValueStyle = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: '1 1 220px', minWidth: 0 }
    // 微标统一采用 4px 矩形 + 1px 细边框，避免满屏圆胶囊造成的视觉噪点。
    const chipBase = { display: 'inline-flex', alignItems: 'center', gap: 5, padding: '1px 7px', borderRadius: 4, border: `1px solid ${T_LINE}`, fontSize: 11.5, fontWeight: 500, lineHeight: 1.5, background: T_SUBTLE, color: 'inherit', whiteSpace: 'nowrap' }
    const chipTones = {
      ok: { background: 'rgba(22,163,74,.10)', borderColor: 'rgba(22,163,74,.28)' },
      warn: { background: 'rgba(217,119,6,.10)', borderColor: 'rgba(217,119,6,.30)' },
      brand: { background: 'rgba(37,99,235,.10)', borderColor: 'rgba(37,99,235,.28)' },
      plain: {}
    }
    const primaryButtonStyle = { ...buttonStyle, background: T_BRAND, borderColor: T_BRAND, color: '#fff', fontWeight: 500 }
    const dangerButtonStyle = { ...buttonStyle, background: 'rgba(220,38,38,.08)', borderColor: 'rgba(220,38,38,.42)', color: T_DANGER, fontWeight: 500 }
    const switchRowStyle = { display: 'flex', alignItems: 'flex-start', gap: 12, padding: '11px 0', borderTop: `1px solid ${T_LINE}` }
    const switchTextStyle = { flex: 1, minWidth: 0, display: 'grid', gap: 2 }
    const switchTitleStyle = { fontWeight: 500, fontSize: 13, color: T_TEXT }
    const switchSubStyle = { color: T_MUTED, fontSize: 12, lineHeight: 1.45 }
    // 注入作用域 CSS：建立中性灰阶变量与克制微交互（干脆背景/边框切换，移除浮夸发亮与缩放）
    const CB_STYLE_ID = 'dsh-codebuddy-ui-styles'
    const CB_CSS = `
.cb-ui {
  --cb-border: ${T_LINE};
  --cb-border-strong: ${T_LINE_STRONG};
  --cb-subtle: rgba(128,128,128,.06);
  --cb-hover: rgba(128,128,128,.11);
  --cb-accent: ${T_BRAND};
  --cb-accent-ring: rgba(37,99,235,.20);
}
.cb-ui button {
  background-color: transparent;
}
.cb-ui button, .cb-ui input, .cb-ui select, .cb-ui textarea, .cb-ui summary {
  transition: background-color .11s ease-out, border-color .11s ease-out, color .11s ease-out, opacity .11s ease-out;
}
.cb-ui button:not(:disabled):not([role="tab"]):not(.cb-hint-btn):not(.cb-seg-btn):hover {
  background-color: var(--cb-hover);
  border-color: var(--cb-border-strong);
}
.cb-ui button:not(:disabled):active {
  opacity: .86;
}
.cb-ui button[role="tab"]:not(:disabled):hover {
  color: var(--dsw-alias-label-primary, inherit) !important;
}
.cb-ui button.cb-seg-btn:not(:disabled):not([aria-pressed="true"]):hover {
  color: var(--dsw-alias-label-primary, inherit) !important;
}
.cb-ui button.cb-hint-btn:not(:disabled):hover {
  background-color: var(--cb-hover) !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
}
.cb-ui button:disabled { opacity: 0.42; cursor: not-allowed !important; }
.cb-ui button:focus-visible, .cb-ui input:focus-visible, .cb-ui select:focus-visible, .cb-ui textarea:focus-visible, .cb-ui summary:focus-visible {
  outline: 2px solid var(--cb-accent);
  outline-offset: 2px;
}
.cb-ui input:not([type="checkbox"]):not([type="radio"]):focus,
.cb-ui select:focus, .cb-ui textarea:focus {
  border-color: var(--cb-accent) !important;
  box-shadow: 0 0 0 2px var(--cb-accent-ring);
}
.cb-ui tbody tr:hover { background: rgba(128,128,128,.045); }
.cb-ui .cb-stack-rows > *:first-child { border-top: none !important; padding-top: 2px !important; }
.cb-ui details > summary .cb-caret { display: inline-block; transition: transform .15s ease-out; }
.cb-ui details[open] > summary .cb-caret { transform: rotate(90deg); }
.cb-ui .cb-hint-btn { position: relative; }
.cb-ui .cb-hint-btn::after { content: ''; position: absolute; inset: -6px; }
.cb-ui .cb-bar-col:hover { opacity: 1 !important; }
.cb-ui .cb-metric-strip {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  border: 1px solid var(--cb-border);
  border-radius: 6px;
  background: var(--cb-subtle);
  overflow: hidden;
}
.cb-ui .cb-metric-item {
  padding: 9px 12px;
  min-width: 0;
  border-left: 1px solid var(--cb-border);
}
.cb-ui .cb-metric-item:first-child { border-left: none; }
.cb-ui button.cb-metric-item {
  border-top: none;
  border-right: none;
  border-bottom: none;
  border-radius: 0;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
  display: grid;
  gap: 2px;
}
.cb-ui button.cb-metric-item:not(:disabled):hover {
  background-color: var(--cb-hover);
  border-color: var(--cb-border);
}
.cb-ui .cb-split-asymmetric {
  display: grid;
  grid-template-columns: minmax(0, 1.85fr) minmax(240px, 1fr);
  gap: 14px;
  align-items: start;
}
@media (max-width: 760px) {
  .cb-ui .cb-split-asymmetric { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .cb-ui .cb-metric-strip {
    grid-auto-flow: row;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .cb-ui .cb-metric-item {
    border-left: none;
    border-top: 1px solid var(--cb-border);
  }
  .cb-ui .cb-metric-item:nth-child(2n) { border-left: 1px solid var(--cb-border); }
  .cb-ui .cb-metric-item:nth-child(-n+2) { border-top: none; }
}
@keyframes cb-shimmer { 0% { opacity: .45 } 50% { opacity: .78 } 100% { opacity: .45 } }
.cb-ui .cb-skeleton { border-radius: 6px; background: rgba(128,128,128,.12); animation: cb-shimmer 1.4s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .cb-ui * { transition: none !important; animation: none !important; }
}
`
    let cbStyleRefs = 0
    function useScopedStyles() {
      React.useEffect(() => {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function' || typeof document.createElement !== 'function' || !document.head?.appendChild) return
        cbStyleRefs += 1
        let el = document.getElementById(CB_STYLE_ID)
        if (!el) {
          el = document.createElement('style')
          el.id = CB_STYLE_ID
          el.textContent = CB_CSS
          document.head.appendChild(el)
        } else if (el.textContent !== CB_CSS) {
          el.textContent = CB_CSS
        }
        // 将引用计数同步存入 DOM dataset，多实例或热重载并存时防止旧闭包误删共享 <style>
        if (el.dataset) el.dataset.cbRefs = String((Number(el.dataset.cbRefs) || 0) + 1)
        return () => {
          cbStyleRefs = Math.max(0, cbStyleRefs - 1)
          const node = document.getElementById(CB_STYLE_ID)
          if (node?.dataset) {
            const nextRefs = Math.max(0, (Number(node.dataset.cbRefs) || 1) - 1)
            node.dataset.cbRefs = String(nextRefs)
            if (nextRefs === 0) node.remove?.()
            return
          }
          if (cbStyleRefs === 0) document.getElementById(CB_STYLE_ID)?.remove?.()
        }
      }, [])
    }
