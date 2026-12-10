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
      try {
        const d = new Date(value)
        return Number.isNaN(d.getTime()) ? String(value ?? '') : d.toLocaleString()
      } catch {
        return String(value ?? '')
      }
    }
    function redactUserPath(value) {
      return String(value ?? '')
        .replace(/([A-Za-z]:\\{1,2}Users\\{1,2})([^\\/\s"'<>|]+)/giu, '$1<user>')
        .replace(/(\/(?:Users|home)\/)([^/\s"'<>|]+)/gu, '$1<user>')
    }
    async function copyText(text) {
      const value = String(text ?? '')
      if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
        try { await navigator.clipboard.writeText(value); return } catch { /* 降级到 execCommand */ }
      }
      if (typeof document === 'undefined' || !document.createElement || !document.body) {
        throw new Error('clipboard-unavailable')
      }
      const area = document.createElement('textarea')
      area.value = value
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.left = '-9999px'
      area.style.top = '0'
      area.style.opacity = '0'
      document.body.appendChild(area)
      try {
        area.focus()
        area.select()
        const ok = typeof document.execCommand === 'function' && document.execCommand('copy')
        if (!ok) throw new Error('copy-failed')
      } finally {
        area.remove()
      }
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
    const T_OK = 'var(--dsw-alias-status-success, #16a34a)'
    const T_WARN = 'var(--dsw-alias-status-warning, #d97706)'
    const T_DANGER = 'var(--dsw-alias-status-danger, #dc2626)'
    const rowStyle = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }
    const switchTextStyle = { flex: 1, minWidth: 0, display: 'grid', gap: 2 }
    const switchTitleStyle = { fontWeight: 500, fontSize: 13, color: T_TEXT }
    const switchSubStyle = { color: T_MUTED, fontSize: 12, lineHeight: 1.45 }
    // 注入作用域 CSS：由 src/client/styles/*.css 编译期拼接内联，零外部依赖
    const CB_STYLE_ID = 'dsh-codebuddy-ui-styles'
    // @styles-block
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
