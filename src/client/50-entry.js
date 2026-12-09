    const name = 'dsh-codebuddy-cli-client'
    const BUNDLE_NAME = 'dsh-codebuddy-cli'
    const inject = ['slots', 'locale', 'configForms', 'layout']
    // A region only appears once its own /status reports ready. Both regions used
    // to render unconditionally, so a user who never enabled the international
    // channel still got a whole page of "not ready" placeholders. cn is the
    // fallback entry and is always kept, so the panel never ends up empty.
    // A bounded retry watches for a region being switched on after this page mounted,
    // without polling a disabled region for ever.
    // 仅在必要时执行有界指数退避探活，并对 focus/visibility 重探施加 30s 冷却节流，
    // 避免单区域用户反复切屏触发冗余请求风暴。
    const REGION_RETRY_DELAYS = [1500, 3000, 5000, 8000]
    const REGION_FOCUS_COOLDOWN_MS = 30000
    function useRegionReadiness(regions) {
      const [ready, setReady] = React.useState({})
      const [pass, setPass] = React.useState(0)
      const retries = React.useRef(0)
      const readyRef = React.useRef(ready)
      readyRef.current = ready
      const lastExhaustedAtRef = React.useRef(0)
      const lookAgain = React.useCallback(() => {
        const allReady = regions.every((region) => readyRef.current[region.id])
        if (allReady) return
        if (lastExhaustedAtRef.current > 0 && Date.now() - lastExhaustedAtRef.current < REGION_FOCUS_COOLDOWN_MS) return
        retries.current = 0
        setPass((value) => value + 1)
      }, [regions])
      React.useEffect(() => {
        // The host page provides window and document; a headless renderer may provide
        // neither, so a listener is attached only when it actually exists.
        const canWindow = typeof window !== 'undefined' && !!window && typeof window.addEventListener === 'function'
        const canDocument = typeof document !== 'undefined' && !!document && typeof document.addEventListener === 'function'
        const onVisible = () => { if (document.visibilityState !== 'hidden') lookAgain() }
        if (canWindow) window.addEventListener('focus', lookAgain)
        if (canDocument) document.addEventListener('visibilitychange', onVisible)
        return () => {
          if (canWindow) window.removeEventListener('focus', lookAgain)
          if (canDocument) document.removeEventListener('visibilitychange', onVisible)
        }
      }, [lookAgain])
      React.useEffect(() => {
        let cancelled = false
        let timer = null
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        const probe = async region => {
          if (region.id === 'cn') return true
          let probeTimer = null
          const probeCtrl = typeof AbortController === 'function' ? new AbortController() : null
          const onParentAbort = () => { try { probeCtrl?.abort() } catch {} }
          if (controller && probeCtrl) controller.signal.addEventListener('abort', onParentAbort, { once: true })
          try {
            if (probeCtrl) probeTimer = setTimeout(() => probeCtrl.abort(), 8000)
            const response = await fetch(region.props.statusUrl, { signal: probeCtrl ? probeCtrl.signal : undefined, cache: 'no-store' })
            if (!response.ok) return false
            const payload = await response.json()
            // A region is live once its own status route answers with a payload: that
            // route only exists while its provider is enabled, and every payload
            // carries `provider`. Waiting for a `status` field the route never sends
            // kept the international tab hidden even after the provider was enabled.
            return payload && (payload.status === 'ready' || typeof payload.provider === 'string')
          } catch { return false } finally {
            if (probeTimer) clearTimeout(probeTimer)
            if (controller && probeCtrl) controller.signal.removeEventListener('abort', onParentAbort)
          }
        }
        Promise.all(regions.map(async region => [region.id, await probe(region)]))
          .then(entries => {
            if (cancelled) return
            const map = Object.fromEntries(entries)
            // 浅比较就绪状态，结果未变时保留原引用避免触发 UnifiedSettingsPage 整树重渲染
            setReady((prev) => {
              const keys = Object.keys(map)
              if (keys.length === Object.keys(prev).length && keys.every((k) => prev[k] === map[k])) return prev
              return map
            })
            const missing = regions.some(region => !map[region.id])
            if (missing && retries.current < REGION_RETRY_DELAYS.length) {
              const delay = REGION_RETRY_DELAYS[retries.current]
              retries.current += 1
              timer = setTimeout(() => setPass(value => value + 1), delay)
            } else {
              lastExhaustedAtRef.current = missing ? Date.now() : 0
            }
          })
        return () => { cancelled = true; if (timer) clearTimeout(timer); if (controller) controller.abort() }
      }, [regions, pass])
      return ready
    }
    function UnifiedSettingsPage({ regions, t }) {
      useScopedStyles()
      const ready = useRegionReadiness(regions)
      const [activeRegion, setActiveRegion] = React.useState('cn')
      const listed = regions.filter(region => ready[region.id])
      const visible = listed.length ? listed : regions.slice(0, 1)
      const current = visible.some(region => region.id === activeRegion) ? activeRegion : visible[0].id
      const regionSwitcher = h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
        h(Segmented, { ariaLabel: t('regionPicker'), value: current, onChange: setActiveRegion, options: visible.map(region => ({ value: region.id, label: t(region.id), dotColor: region.id === 'intl' ? '#0284c7' : '#2563eb' })) }),
        h(Hint, { label: t('hintShow') }, t('regionNote')))
      return h('div', { className: 'cb-ui', style: { height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 } },
        ...visible.map(region => h('div', { key: region.id, hidden: current !== region.id, 'data-region': region.id, style: { display: current === region.id ? 'block' : 'none', flex: 1, minHeight: 0 } }, h(CodeBuddySettingsPage, { ...region.props, activeRegion: current === region.id, regionSwitcher }))))
    }
    // @locales-blocks:guidance
    function apply(ctx) {
      const commonZh = { ...localeZh, ...feedbackZh, ...guidanceZh, sidebarEntry: 'CodeBuddy', pageEntryHint: '从左侧 CodeBuddy 打开统一配置页，在页内分别配置国内和国际通道。', channelUnavailable: '此通道配置尚未就绪或未启用，请检查插件组件状态。', regionPicker: '配置区域', cn: '国内版', intl: '国际版', regionNote: '此处切换只改变配置页面。对话使用哪个区域，取决于会话中选择的提供方；两侧分别登录和统计。' }
      const commonEn = { ...localeEn, ...feedbackEn, ...guidanceEn, sidebarEntry: 'CodeBuddy', pageEntryHint: 'Open CodeBuddy in the sidebar to configure China and International separately.', channelUnavailable: 'This channel is not ready or enabled. Check its plugin component.', regionPicker: 'Configuration region', cn: 'China', intl: 'International', regionNote: 'This changes the settings view only. Conversation providers determine routing. Each region has separate sign-in and usage.' }
      ctx.effect(() => ctx.locale.register('settings.codebuddy-cli', { zh: commonZh, en: commonEn }), 'codebuddy: common locales')
      const actionLabels = common => Object.fromEntries(['accountLabel', 'accountAdd', 'accountUse', 'accountLegacy', 'accountRemove', 'accountConfirmRemove', 'accountCancel', 'accountSelected', 'accountPrepare', 'accountsTitle'].map(key => [key, common[key]]))
      ctx.effect(() => ctx.locale.register('settings.codebuddy-cli-intl-unified', { zh: { ...commonZh, ...intlLocaleZh, ...actionLabels(commonZh) }, en: { ...commonEn, ...intlLocaleEn, ...actionLabels(commonEn) } }), 'codebuddy: international locales')
      const t = ctx.locale.bind('settings.codebuddy-cli')
      const regions = ['cn', 'intl'].map(id => ({ id, ns: 'llm-codebuddy-cli-' + id, props: {
        region: id, legacyForm: ctx.configForms.get('llm-codebuddy-cli-' + id),
        statusUrl: '/plugins/dsh-codebuddy-cli-' + id + '/status',
        actionUrl: '/plugins/dsh-codebuddy-cli-' + id + '/actions',
        diagnosticsUrl: '/plugins/dsh-codebuddy-cli-' + id + '/diagnostics',
        usageUrl: '/plugins/dsh-codebuddy-cli-' + id + '/usage',
        accountsUrl: '/plugins/dsh-codebuddy-cli-' + id + '/accounts',
        officialHome: id === 'cn' ? 'https://www.codebuddy.cn' : 'https://www.codebuddy.ai',
        t: id === 'cn' ? t : ctx.locale.bind('settings.codebuddy-cli-intl-unified')
      }}))
      const openPage = () => ctx.layout.selectPanel(PANEL_ID)
      ctx.effect(() => ctx.configForms.whileServed(regions.map(region => region.ns), () => {
        const disposers = [
          ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: 'settings.codebuddy-cli', inject: () => ({ regions, t }) }, UnifiedSettingsPage)),
          ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 20, label: () => t('sidebarEntry'), locale: 'settings.codebuddy-cli' }, Icon))
        ]
        return () => {
          if (ctx.layout.panelInfo.getSnapshot().activePanelId === PANEL_ID) ctx.layout.selectPanel(null)
          for (const dispose of disposers.reverse()) dispose()
        }
      }), 'codebuddy: unified page')
      for (const region of regions) ctx.effect(() => ctx.configForms.whileServed([region.ns], () => ctx.slots.inject('plugins.row.config', () => ctx.slots.register({
        name: 'plugins.row.config', key: `${BUNDLE_NAME}#${region.ns}`, locale: 'settings.codebuddy-cli', inject: () => ({ t, openPage })
      }, SettingsLauncher))), 'codebuddy: ' + region.id + ' entry')
    }
    Object.assign(exports, { BUNDLE_NAME, apply, inject, name, createFeedbackKit, IssueFeedback })
    return module.exports
  }
})
