    // 多账号管理页签：独立管理账号增删改、额度查询缓存、授权引导与打卡/续期维护状态
    const AccountsTab = React.memo(function AccountsTab({
      active, region, t, statusUrl, actionUrl, accountsUrl, officialHome,
      accountState, accountError, rotation, cliRuntime, usageSummary, maintenance,
      snapshotReady, activeRegion, action, dirty, readOnly,
      mountedRef, fetchBounded, applyStatus, setAction, clearNotice,
      showOk, showError, showInfo, guidance, accountAction, revealCliPath, onGoToRewrite
    }) {
      const [balances, setBalances] = React.useState({})
      const [quotaUrls, setQuotaUrls] = React.useState({})
      const [quotaBusy, setQuotaBusy] = React.useState({})
      const [quotaNotes, setQuotaNotes] = React.useState({})
      const [addStep, setAddStep] = React.useState('')
      const [pendingAdd, setPendingAdd] = React.useState('')
      const [confirmAccountRemoval, setConfirmAccountRemoval] = React.useState('')
      const [renamingId, setRenamingId] = React.useState('')
      const [renameDraft, setRenameDraft] = React.useState('')
      const [maintBusy, setMaintBusy] = React.useState('')
      // 用状态时间快照代替渲染函数内直接调用 Date.now()，保持 React 19 纯渲染约束
      const [nowMs, setNowMs] = React.useState(() => Date.now())
      const quotaAsked = React.useRef(null)
      const quotaSeq = React.useRef({})
      const quotaActionSeq = React.useRef({})

      const nextQuotaSeq = (key) => {
        const next = (quotaSeq.current[key] || 0) + 1
        quotaSeq.current[key] = next
        return next
      }

      const nextQuotaActionSeq = (key) => {
        const next = (quotaActionSeq.current[key] || 0) + 1
        quotaActionSeq.current[key] = next
        return next
      }

      const clearAccountUiCache = (id) => {
        if (!id) return
        nextQuotaSeq(id)
        nextQuotaActionSeq(id)
        quotaAsked.current?.delete(id)
        setQuotaBusy((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setBalances((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setQuotaUrls((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
        setQuotaNotes((cur) => { if (!(id in cur)) return cur; const next = { ...cur }; delete next[id]; return next })
      }

      const loadBalances = async (rows) => {
        await Promise.all(rows.map(async (row) => {
          const key = row.id || 'legacy'
          const seq = nextQuotaSeq(key)
          try {
            const response = await fetchBounded(actionUrl, {
              method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
              body: JSON.stringify({ action: 'quotaRead', accountId: row.id ?? null }), cache: 'no-store'
            }, 25000)
            const result = await response.json()
            if (!mountedRef.current || quotaSeq.current[key] !== seq) return
            const nextBal = (result && result.ok === true && result.balance)
              ? result.balance
              : { available: false, code: typeof result?.code === 'string' ? result.code : 'QUOTA_NOT_AUTHORIZED' }
            setBalances((current) => ({ ...current, [key]: nextBal }))
          } catch {
            if (!mountedRef.current || quotaSeq.current[key] !== seq) return
            quotaAsked.current?.delete(key)
            setBalances((current) => ({ ...current, [key]: { available: false, code: 'QUOTA_NETWORK' } }))
          }
        }))
      }

      React.useEffect(() => {
        quotaAsked.current?.clear()
      }, [actionUrl, region])

      React.useEffect(() => {
        setNowMs(Date.now())
      }, [balances])

      React.useEffect(() => {
        if (!snapshotReady || activeRegion === false) return
        if (!active || !accountState) return
        if (!quotaAsked.current) quotaAsked.current = new Map()
        const defaultSigned = Boolean(accountState.defaultLogin?.present && accountState.defaultLogin?.code === '')
        const includeDefault = region !== 'intl' || accountState.supported === false
        const rows = (includeDefault ? [{ id: null, pathError: false, signedIn: defaultSigned }] : [])
          .concat((accountState.accounts || []).map((account) => ({ id: account.id, pathError: account.pathError === true, signedIn: account.credentialsPresent === true })))
        // 凭据状态由未登录变为已登录后自动失效缓存并重新查询额度，避免卡在“无凭据”
        const pending = rows.filter((row) => !row.pathError && (!quotaAsked.current.has(row.id || 'legacy') || quotaAsked.current.get(row.id || 'legacy') !== row.signedIn))
        if (!pending.length) return
        for (const row of pending) quotaAsked.current.set(row.id || 'legacy', row.signedIn)
        loadBalances(pending)
      }, [snapshotReady, activeRegion, region, actionUrl, active, accountState])

      if (!accountState) {
        return h(SettingsSection, { role: 'tabpanel', id: `cb-panel-${region}-accounts`, 'aria-labelledby': `cb-tab-${region}-accounts`, className: 'cb-section-plain', group: 'accounts', active: active ? 'accounts' : '' },
          h('div', { role: 'status', 'aria-label': t('accountsTitle'), style: { display: 'grid', gap: 10 } },
            h(Skeleton, { height: 24, width: '36%' }),
            h(Skeleton, { height: 76 }),
            h(Skeleton, { height: 76 })))
      }

      const runAccountAction = async (name, id, extra) => {
        const ok = await accountAction(name, id, extra)
        if (ok && mountedRef.current) {
          setConfirmAccountRemoval('')
          if (name === 'remove') clearAccountUiCache(id)
        }
        return ok
      }

      const postAccounts = async (body) => {
        try {
          const response = await fetchBounded(accountsUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify(body), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return null
          if (!response.ok || !isStatus(result)) { showError(typeof result.message === 'string' ? result.message : t('actionFailed')); return null }
          applyStatus(result)
          return result
        } catch { if (mountedRef.current) showError(t('actionFailed')); return null }
      }

      const addAccount = async () => {
        if (action || dirty || readOnly || accountState.storageError) return
        const beforeIds = new Set((accountState.accounts ?? []).map((item) => item.id))
        const taken = new Set((accountState.accounts ?? []).map((item) => item.label))
        let index = 1
        while (taken.has(translate(t, 'accountAutoLabel', { count: index })) && index < 99) index += 1
        const label = translate(t, 'accountAutoLabel', { count: index })
        setAction('accounts'); clearNotice(); setAddStep('started')
        try {
          const added = await postAccounts({ action: 'add', label })
          if (!mountedRef.current) return
          if (!added) { setAddStep(''); return }
          const createdList = added.accounts?.accounts ?? []
          // 优先使用服务端精准返回的 addedAccountId，其次通过 ID 差集识别，最后再回退 label 匹配
          const createdId = (typeof added.addedAccountId === 'string' && added.addedAccountId)
            || createdList.find((item) => !beforeIds.has(item.id))?.id
            || createdList.find((item) => item.label === label)?.id
          if (!createdId) { showError(t('actionFailed')); setAddStep(''); return }
          setPendingAdd(createdId)
          const prepared = await postAccounts({ action: 'prepareLogin', id: createdId })
          if (!mountedRef.current) return
          if (!prepared) {
            setAddStep('')
            setPendingAdd('')
            // 自动回滚未初始化的占位账号，避免 CLI 未就绪时重复点击新增残留孤儿账号
            const removed = await postAccounts({ action: 'remove', id: createdId })
            if (removed && mountedRef.current) clearAccountUiCache(createdId)
          }
        } finally { if (mountedRef.current) setAction('') }
      }

      const confirmAccountLogin = async () => {
        if (action || readOnly) return
        setAction('accounts')
        try {
          const response = await fetchBounded(`${statusUrl}?checkCli=1`, { cache: 'no-store' }, 25000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok || !isStatus(result)) { showError(t('actionFailed')); return }
          applyStatus(result)
          const row = (result.accounts?.accounts ?? []).find((item) => item.id === pendingAdd)
          if (row?.credentialsPresent) {
            const confirmedId = pendingAdd
            clearAccountUiCache(confirmedId)
            quotaAsked.current?.set(confirmedId, true)
            void loadBalances([{ id: confirmedId, pathError: false }])
            showOk(t('accountLoginConfirmed'))
            setAddStep('')
            setPendingAdd('')
          }
          else showInfo(t('accountLoginNotYet'))
        } catch { if (mountedRef.current) showError(t('actionFailed')) } finally { if (mountedRef.current) setAction('') }
      }

      const cancelAdd = async () => {
        if (action || readOnly) return
        const id = pendingAdd
        const signedIn = Boolean((accountState.accounts ?? []).find((item) => item.id === id)?.credentialsPresent)
        setAddStep(''); setPendingAdd('')
        if (id && !signedIn) {
          setAction('accounts')
          try {
            const removed = await postAccounts({ action: 'remove', id })
            if (removed && mountedRef.current) clearAccountUiCache(id)
          } finally { if (mountedRef.current) setAction('') }
        }
      }

      const quotaAction = async (name, accountId) => {
        const key = accountId || 'legacy'
        if (quotaBusy[key]) return
        const seq = nextQuotaActionSeq(key)
        nextQuotaSeq(key)
        setQuotaBusy((current) => ({ ...current, [key]: true })); clearNotice()
        setQuotaNotes((current) => ({ ...current, [key]: null }))
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, accountId: accountId ?? null }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current || quotaActionSeq.current[key] !== seq) return
          if (!result || result.ok !== true) {
            const code = typeof result?.code === 'string' ? result.code : ''
            setQuotaNotes((current) => ({
              ...current,
              [key]: { tone: 'bad', text: code && guidance(code) ? guidance(code) : (typeof result?.message === 'string' && result.message ? result.message : t('quotaFailed')) }
            }))
            if (name !== 'quotaPoll') setQuotaUrls((current) => ({ ...current, [key]: '' }))
            return
          }
          if (result.balance) setBalances((current) => ({ ...current, [key]: result.balance }))
          if (name === 'quotaStart') {
            const url = typeof result.url === 'string' ? result.url : ''
            setQuotaUrls((current) => ({ ...current, [key]: url }))
            if (url) showInfo(t('quotaAuthorizeHint')); else showError(t('quotaUnavailable'))
          } else if (name === 'quotaDisconnect') {
            setQuotaUrls((current) => ({ ...current, [key]: '' })); showOk(t('quotaDisconnected'))
          } else {
            setQuotaUrls((current) => ({ ...current, [key]: '' }))
            setQuotaNotes((current) => ({
              ...current,
              [key]: { tone: 'ok', text: translate(t, 'quotaRefreshedAt', { time: formatTime(Date.now()) }) }
            }))
          }
        } catch {
          if (mountedRef.current && quotaActionSeq.current[key] === seq) showError(t('quotaFailed'))
        } finally {
          if (mountedRef.current && quotaActionSeq.current[key] === seq) {
            setQuotaBusy((current) => { const next = { ...current }; delete next[key]; return next })
          }
        }
      }

      const creditPackages = (key) => {
        const bal = balances[key]
        if (!bal || !bal.available) return null
        const qBusy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const packages = bal.packages ?? []
        if (!packages.length) return h('span', { style: { fontSize: 12, color: T_MUTED } }, t('quotaEmpty'))
        return h('details', { style: { width: '100%', paddingTop: 6, borderTop: '1px solid var(--cb-border-subtle)' } },
          h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED, display: 'flex', alignItems: 'center', gap: 6 } },
            h(Chevron, { size: 11 }),
            translate(t, 'quotaPackages', { count: packages.length })),
          h('div', { style: { display: 'grid', gap: 8, marginTop: 8 } },
            ...packages.map((item, index) => {
              const pTotal = Number(item.total) || 0
              const pRemain = Math.max(0, Number(item.remain) || 0)
              const pPct = pTotal > 0 ? Math.min(100, Math.round((pRemain / pTotal) * 100)) : 0
              const expMs = item.expireAt ? (typeof item.expireAt === 'number' ? item.expireAt : Date.parse(item.expireAt)) : NaN
              const daysLeft = Number.isFinite(expMs) ? Math.ceil((expMs - nowMs) / 86400000) : null
              const expUrgent = daysLeft !== null && daysLeft <= 7
              return h('div', { key: (item.name || 'pkg') + index, style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED } },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' } },
                  h('span', { style: { color: T_TEXT, fontWeight: 500 } }, item.name),
                  h('span', { className: 'cb-mono', style: { fontSize: 11.5 } }, `${pRemain} / ${pTotal}`)),
                Number.isFinite(expMs) ? h('span', { style: { fontSize: 11.5, color: expUrgent ? T_WARN : T_MUTED, fontWeight: expUrgent ? 600 : 400 } },
                  translate(t, 'quotaExpire', { time: formatTime(expMs) }) + (daysLeft !== null && daysLeft >= 0 ? translate(t, 'quotaDaysLeft', { days: daysLeft }) : '')) : null,
                pTotal > 0 ? h('div', { style: { height: 4, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
                  h('div', { style: { width: `${pPct}%`, height: '100%', borderRadius: 999, background: pPct < 10 ? T_DANGER : pPct < 30 ? T_WARN : 'var(--cb-accent)' } })) : null)
            }),
            bal.source === 'device' ? h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm cb-btn-ghost', style: { justifySelf: 'start', marginTop: 2 }, onClick: () => quotaAction('quotaDisconnect', accountId) }, t('quotaDisconnect')) : null))
      }

      const creditPanel = (key, { showPackages = true } = {}) => {
        const bal = balances[key]
        const qBusy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const safeOfficialHome = typeof bal?.officialHome === 'string' && /^https:\/\//iu.test(bal.officialHome) ? bal.officialHome : officialHome
        const official = h(SafeExternalLink, { href: safeOfficialHome, style: { fontSize: 12, whiteSpace: 'nowrap' } }, `${t('openHome')} ↗`)
        if (!bal) return h('div', { className: 'cb-credit-panel', role: 'status', 'aria-label': t('quotaLoading') },
          h(Skeleton, { height: 26 }),
          h(Skeleton, { height: 8, width: '72%' }))
        if (!bal.available) {
          const url = quotaUrls[key]
          const identityExplains = key === 'legacy' && String(bal.code ?? '').startsWith('CLI_CREDENTIAL_')
          const regionHostRe = region === 'intl' ? /(?:^|\.)(?:workbuddy|codebuddy)\.ai$/iu : /(?:^|\.)(?:workbuddy|codebuddy)\.cn$/iu
          let foreignLink = false
          if (url) {
            try { foreignLink = !regionHostRe.test(new URL(String(url)).hostname) } catch { foreignLink = true }
          }
          return h('div', { className: 'cb-credit-panel', style: { justifyItems: 'start' } },
            identityExplains ? null : h('span', { style: { fontSize: 12, color: T_MUTED, lineHeight: 1.5 } }, guidance(bal.code ?? 'QUOTA_NOT_AUTHORIZED') || t('quotaNotAuthorized')),
            url ? h('div', { style: { display: 'grid', gap: 6, width: '100%' } },
              h('code', { className: 'cb-input cb-mono', style: { padding: '6px 8px', overflowWrap: 'anywhere', fontSize: 11.5 } }, url),
              foreignLink ? h('span', { style: { fontSize: 11.5, color: T_WARN } }, t('quotaAuthForeignRegion')) : null,
              h('div', { style: rowStyle },
                h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm', onClick: async () => { try { await copyText(url); showOk(t('copied')) } catch { showError(t('actionFailed')) } } }, t('copyAuthLink')),
                h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm', onClick: () => quotaAction('quotaPoll', accountId) }, qBusy ? t('saving') : t('quotaCompleteAuth')))) : null,
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%', flexWrap: 'wrap' } },
              url ? null : h('button', { type: 'button', disabled: qBusy, className: 'cb-btn cb-btn-sm', onClick: () => quotaAction('quotaStart', accountId) }, qBusy ? t('saving') : t('quotaAuthorize')),
              official))
        }
        const qTotal = Number(bal.total) || 0
        const qRemain = Math.max(0, Number(bal.remain) || 0)
        const qPct = qTotal > 0 ? Math.min(100, Math.round((qRemain / qTotal) * 100)) : 0
        const barBg = qPct < 10 ? T_DANGER : qPct < 30 ? T_WARN : 'var(--cb-accent)'
        return h('div', { className: 'cb-credit-panel' },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
              h('span', { className: 'cb-mono', style: { fontSize: 22, fontWeight: 650, color: T_TEXT, letterSpacing: '-.025em', lineHeight: 1.1 } }, String(bal.remain ?? 0)),
              h('span', { style: { fontSize: 11.5, color: T_MUTED } }, `${t('quotaUnit')} · ${t('quotaRemain')}`)),
            h('div', { className: 'cb-num', style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: T_MUTED, flexWrap: 'wrap' } },
              h('span', null, `${t('quotaTotal')} `, h('strong', { style: { color: T_TEXT, fontWeight: 550 } }, String(bal.total ?? 0))),
              h('span', { style: { opacity: .4 } }, '/'),
              h('span', null, `${t('quotaUsed')} `, h('strong', { style: { color: T_TEXT, fontWeight: 550 } }, String(bal.used ?? 0))))),
          qTotal > 0 ? h('div', { title: `${qPct}%`, style: { width: '100%', height: 6, borderRadius: 999, background: 'var(--cb-bg-well)', overflow: 'hidden' } },
            h('div', { style: { width: `${qPct}%`, height: '100%', borderRadius: 999, background: barBg, transition: 'width .2s ease-out' } })) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('span', { style: { fontSize: 12, color: T_MUTED } },
              `${qTotal > 0 ? translate(t, 'quotaPctLeft', { pct: qPct }) : ''}${t(bal.source === 'cli' ? 'quotaSourceCli' : 'quotaSourceDevice')}`),
            official),
          showPackages ? creditPackages(key) : null)
      }

      const usageLine = (account) => account
        ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountUsage', { calls: account.usage?.calls || 0, input: account.usage?.inputTokens || 0, output: account.usage?.outputTokens || 0, cancelled: account.usage?.cancelledRequests || 0, offloads: account.usage?.imageOffloadRequests || 0, images: account.usage?.offloadImagesRequested || 0, history: account.usage?.historyOffloadedImages || 0 }))
        : null
      const lastUsedLine = (account) => account?.lastUsedAt
        ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'lastUsed', { time: formatTime(account.lastUsedAt) }))
        : null
      const copyLoginCommand = async (command) => {
        try { await copyText(command); showOk(t('copiedLoginCommand')) } catch { showInfo(t('loginHelp')) }
      }

      const accountRows = Array.isArray(accountState.accounts) ? accountState.accounts : []
      const multiSupported = accountState.supported === true
      const includeDefault = region !== 'intl' || !multiSupported
      const currentAccount = multiSupported ? (accountRows.find((item) => item.id === (accountState.selectedId ?? null)) ?? null) : null
      const currentSignedIn = currentAccount ? currentAccount.credentialsPresent === true : false
      const currentKey = currentAccount ? currentAccount.id : 'legacy'
      const currentLabel = currentAccount ? (currentAccount.identity?.nickname || currentAccount.label) : (includeDefault ? t('accountDefaultAccount') : '—')
      const currentIdentity = currentAccount ? currentAccount.identity : accountState.defaultLogin
      const currentIdentityCode = currentAccount ? currentAccount.identityCode : accountState.defaultLogin?.code
      const signedInCount = (includeDefault ? (accountState.defaultLogin?.present && accountState.defaultLogin?.code === '' ? 1 : 0) : 0) + (multiSupported ? accountRows.filter((item) => item.credentialsPresent).length : 0)
      const totalAccountSlots = (multiSupported ? accountRows.length : 0) + (includeDefault ? 1 : 0)
      const noDefaultHere = !includeDefault && !currentAccount
      const currentBalance = balances[currentKey]
      const pendingRow = pendingAdd ? accountRows.find((item) => item.id === pendingAdd) ?? null : null
      const addCommand = pendingRow?.loginCommand || ''
      const rotationOn = (rotation ?? 'off') === 'quota'

      const summaryCells = [
        ['cb-account-current', 'accountSummaryCurrent', currentLabel, true],
        ['cb-account-list', 'accountSummarySigned', `${signedInCount} / ${totalAccountSlots}`, true],
        ['cb-account-current', 'quotaRemain', !noDefaultHere && currentBalance?.available ? translate(t, 'accountCreditsLeft', { credits: currentBalance.remain ?? 0 }) : '—', !noDefaultHere && Boolean(currentBalance?.available)],
        ...(multiSupported ? [['cb-rewrite', 'accountSummaryRotation', rotationOn ? t('accountOn') : t('accountOff'), rotationOn]] : [])
      ]

      const identityLine = (identity, code) => {
        if (!identity) return null
        if (identity.present && code === '') {
          return h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountIdentity', {
            nickname: identity.nickname || t('sizeUnknown'),
            uid: identity.uid ? identity.uid.slice(0, 8) : t('sizeUnknown'),
            time: identity.expiresAt ? formatTime(identity.expiresAt) : t('sizeUnknown')
          }))
        }
        if (code === 'CLI_CREDENTIAL_FOREIGN_REGION') {
          return h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'accountIdentityFOREIGN_REGION', {
            nickname: identity.nickname || t('sizeUnknown'),
            domain: identity.domain || t('sizeUnknown')
          }))
        }
        return h('span', { style: { fontSize: 12, color: T_MUTED } }, t(code ? 'accountIdentity' + code.replace('CLI_CREDENTIAL_', '') : 'accountNoCredential'))
      }

      const quotaNoteLine = (key) => {
        const note = quotaNotes[key]
        if (!note) return null
        return h('span', { style: { fontSize: 12, color: note.tone === 'bad' ? T_WARN : T_MUTED } }, note.text)
      }
      const rowStatus = (account) => account.pathError ? t('accountPathError')
        : account.credentialsPresent ? t('accountStatusSignedIn')
          : t('accountNoCredential')

      const refreshAll = async () => {
        const targets = []
        const everyday = accountState.defaultLogin
        if (includeDefault && (
          (everyday?.present && (everyday.code === '' || everyday.code === 'CLI_CREDENTIAL_EXPIRED' || everyday.code === 'CLI_CREDENTIAL_ENCRYPTED'))
          || balances.legacy?.available === true
        )) targets.push(null)
        for (const account of accountRows) {
          if (!multiSupported) break
          if (account.pathError) continue
          if (
            account.credentialsPresent === true
            || account.identityCode === 'CLI_CREDENTIAL_ENCRYPTED'
            || account.identityCode === 'CLI_CREDENTIAL_EXPIRED'
            || balances[account.id]?.available === true
          ) targets.push(account.id)
        }
        await Promise.all(targets.map((id) => quotaAction('quotaRefresh', id)))
      }

      const accountDisplayName = (key) => {
        if (!key || key === 'legacy') return accountState.defaultLogin?.nickname || t('accountDefaultAccount')
        const matched = accountRows.find((r) => r.id === key)
        return matched?.identity?.nickname || matched?.label || String(key).slice(0, 8)
      }

      const runMaintenance = async (kind, payload = { all: true }) => {
        if (maintBusy) return
        setMaintBusy(kind)
        clearNotice()
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: kind, ...payload }),
            cache: 'no-store'
          }, 120000)
          const result = await response.json()
          if (!mountedRef.current) return
          if (!response.ok) { showError(typeof result?.message === 'string' ? result.message : t('actionFailed')); return }
          let summary = ''
          if (result?.results && typeof result.results === 'object' && Object.keys(result.results).length > 0) {
            const entries = Object.entries(result.results)
            let okCount = 0
            let failCount = 0
            const lines = []
            for (const [acctKey, item] of entries) {
              const rec = item?.checkin || item?.keepalive
              const ok = Boolean(item?.ok)
              if (ok) okCount += 1
              else failCount += 1
              const msg = rec?.message || item?.message || (ok ? 'OK' : (item?.code || t('actionFailed')))
              lines.push(translate(t, 'maintBatchItem', { icon: ok ? '✓' : '✗', name: accountDisplayName(acctKey), msg }))
            }
            const head = translate(t, 'maintBatchHead', { ok: okCount, fail: failCount })
            summary = `${head}\n${lines.join('\n')}`
          } else {
            const rec = result?.checkin || result?.keepalive
            summary = rec?.message || result?.message || (result?.ok ? 'OK' : (result?.error || t('actionFailed')))
          }
          const msgText = translate(t, kind === 'checkin' ? 'checkinDone' : 'keepaliveDone', { msg: summary })
          if (result?.ok === false) showError(msgText); else showOk(msgText)
          try {
            const st = await fetchBounded(statusUrl, { cache: 'no-store' }, 15000).then((r) => r.ok ? r.json() : null)
            if (mountedRef.current && isStatus(st)) applyStatus(st)
          } catch { /* ignore */ }
        } catch {
          if (mountedRef.current) showError(t('actionFailed'))
        } finally {
          if (mountedRef.current) setMaintBusy('')
        }
      }

      const maintBadgeLine = (key) => {
        const ck = maintenance?.checkin?.[key]
        const ka = maintenance?.keepalive?.[key]
        if (!ck && !ka) return null
        return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11.5, color: T_MUTED } },
          ck ? h(Chip, { tone: ck.ok ? (ck.notRecorded ? 'plain' : 'ok') : 'warn' }, ck.message || (ck.ok ? 'OK' : ck.code)) : null,
          ka ? h(Chip, { tone: ka.ok ? 'plain' : 'warn' }, ka.message || (ka.ok ? 'OK' : ka.code)) : null)
      }

      const creditActions = (key, buttons) => h('div', { style: { display: 'grid', gap: 8, justifyItems: 'stretch', minWidth: 0 } },
        creditPanel(key, { showPackages: true }),
        quotaNoteLine(key),
        h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' } }, buttons))

      const rowBlock = (key, title, statusText, detail, buttons, withCredits = true, rowIdentity = null, rowIdentityCode = '') => {
        const cleanSigned = rowIdentity?.present && rowIdentityCode === ''
        const displayName = cleanSigned ? (rowIdentity.nickname || title) : title
        return h('div', { key, className: 'cb-acct-row' },
          h('div', { className: 'cb-acct-grid' },
            h('div', { style: { display: 'grid', gap: 8, minWidth: 0 } },
              h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 10, minWidth: 0 } },
                h(AvatarBadge, { name: displayName, tone: cleanSigned ? 'ok' : 'brand', small: true }),
                h('div', { style: { display: 'grid', gap: 4, minWidth: 0 } },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                    h('strong', { style: { fontSize: 14.5, fontWeight: 650, color: T_TEXT, lineHeight: 1.3 } }, displayName),
                    cleanSigned ? h(Chip, { tone: 'ok', dot: true }, t('accountStatusSignedIn')) : null),
                  cleanSigned
                    ? h('span', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } },
                        `${rowIdentity.uid ? rowIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${rowIdentity.expiresAt ? formatTime(rowIdentity.expiresAt) : t('sizeUnknown')}`)
                    : null)),
              statusText ? h('span', { style: { fontSize: 12, color: T_MUTED } }, statusText) : null,
              detail,
              maintBadgeLine(key)),
            withCredits
              ? creditActions(key, buttons)
              : h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', alignSelf: 'center' } }, buttons)))
      }

      const otherRows = []
      if (currentAccount && region !== 'intl') {
        const defId = accountState.defaultLogin
        const defClean = defId?.present && defId.code === ''
        otherRows.push(rowBlock('legacy', t('accountDefaultAccount'),
          accountState.defaultAccountId ? (defId?.present ? null : t('accountNoCredential')) : t('accountDefaultEmpty'),
          h(React.Fragment, null,
            !defClean && defId?.present ? identityLine(defId, defId.code) : null),
          [h('button', { key: 'use', type: 'button', className: 'cb-btn cb-btn-sm', disabled: !!action || dirty || readOnly || !!accountState.storageError, onClick: () => runAccountAction('select', null) }, t('accountUse'))],
          true, defId, defId?.code ?? ''))
      }
      for (const account of accountRows) {
        if (currentAccount && account.id === currentAccount.id) continue
        if (addStep && pendingAdd === account.id) continue
        const signedIn = account.credentialsPresent === true
        const cleanSigned = signedIn && account.identity?.present && (account.identityCode ?? '') === ''
        const buttons = [h('button', { key: 'use', type: 'button', className: 'cb-btn cb-btn-sm', disabled: !!action || dirty || readOnly || account.pathError, onClick: () => runAccountAction('select', account.id) }, t('accountUse'))]
        if (renamingId === account.id) {
          const commitRename = async () => {
            if (!renameDraft.trim() || action || readOnly) return
            const ok = await runAccountAction('rename', account.id, { label: renameDraft.trim() })
            if (ok && mountedRef.current) { setRenamingId(''); setRenameDraft('') }
          }
          buttons.push(h(InlineRename, {
            key: 'rename-form',
            compact: true,
            value: renameDraft,
            onChange: setRenameDraft,
            onSave: commitRename,
            onCancel: () => { setRenamingId(''); setRenameDraft('') },
            placeholder: account.label,
            ariaLabel: t('accountLabel'),
            saveLabel: t('renameSaveBtn'),
            cancelLabel: t('renameCancelBtn'),
            disabled: !!action || readOnly
          }))
        } else {
          buttons.push(h('button', { key: 'rename', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(account.id); setRenameDraft(account.label || '') } }, t('renameBtn')))
        }
        if (confirmAccountRemoval === account.id) {
          buttons.push(h('button', { key: 'confirm', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-danger', disabled: !!action || readOnly, onClick: () => runAccountAction('remove', account.id) }, t('accountConfirmRemove')))
          buttons.push(h('button', { key: 'cancel', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => setConfirmAccountRemoval('') }, t('accountCancel')))
        } else {
          buttons.push(h('button', { key: 'remove', type: 'button', className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', disabled: !!action || dirty || readOnly || account.activeCalls > 0, onClick: () => { setRenamingId(''); setRenameDraft(''); setConfirmAccountRemoval(account.id) } }, t('accountRemove')))
        }
        otherRows.push(rowBlock(account.id, account.identity?.nickname || account.label,
          account.exhaustedUntil ? translate(t, 'accountExhausted', { time: formatTime(account.exhaustedUntil) }) : signedIn ? null : rowStatus(account),
          h(React.Fragment, null,
            signedIn && !cleanSigned ? identityLine(account.identity, account.identityCode) : null,
            signedIn ? null : h('div', { style: { display: 'grid', gap: 8 } },
              h('button', { type: 'button', className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' }, disabled: !!action || dirty || readOnly || account.pathError, onClick: () => runAccountAction('prepareLogin', account.id) }, t('accountPrepare')),
              account.loginCommand ? h('code', { className: 'cb-input cb-mono', style: { padding: '6px 8px', overflowWrap: 'anywhere', fontSize: 11.5 } }, account.loginCommand) : null,
              account.loginCommand ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' }, onClick: () => copyLoginCommand(account.loginCommand) }, t('copyLogin')) : null)),
          buttons, signedIn, signedIn ? account.identity : null, account.identityCode ?? ''))
      }

      const currentDisplayName = (currentIdentity?.present && currentIdentityCode === '' && currentIdentity.nickname) ? currentIdentity.nickname : currentLabel
      return h(SettingsSection, { active: active ? 'accounts' : '', group: 'accounts', className: 'cb-section-plain', role: 'tabpanel', id: `cb-panel-${region}-accounts`, 'aria-labelledby': `cb-tab-${region}-accounts` },
        h('div', { style: { display: 'grid', gap: 4 } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind: 'accounts', size: 14 })),
            h('h2', { style: { margin: 0, fontSize: 15, fontWeight: 650, color: T_TEXT } }, t('accountsTitle')),
            h(Hint, { label: t('hintShow') }, [translate(t, 'accountValidation', { versions: accountState.requiredCliVersion || ACCOUNT_CLI_VERSION }), t('accountPrivacy')].join(' '))),
          // 使用 div 而非 p：Hint 浮层内部渲染 div 与 Notice(p)，放在 p 内会触发 React validateDOMNesting 非法嵌套警告
          h('div', { style: { margin: 0, fontSize: 12.5, color: T_MUTED, lineHeight: 1.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
            h('span', null, t('accountNote')),
            cliRuntime === 'native' ? h(Hint, { label: t('hintShow') }, t('accountNativeNotice')) : null)),
        accountState.storageError ? h('p', { role: 'alert', style: { margin: 0, color: T_DANGER, fontSize: 12.5 } }, t('accountStoreError')) : null,
        accountError ? h('div', { role: 'alert', style: { padding: '10px 14px', borderRadius: 8, border: '1px solid var(--cb-danger-border)', background: 'var(--cb-danger-soft)', fontSize: 12.5, color: T_TEXT, display: 'grid', gap: 4 } },
          h('strong', null, translate(t, 'accountErrorTitle', { code: accountError })),
          guidance(accountError) ? h('span', { style: { color: T_MUTED } }, guidance(accountError)) : null) : null,
        !multiSupported ? h(Notice, null, t('accountUnsupported')) : null,
        h(React.Fragment, null,
          h('div', { className: 'cb-metric-strip' },
            ...summaryCells.map(([target, labelKey, val, tone], index) => h('button', {
              key: labelKey + index,
              type: 'button',
              className: 'cb-metric-item',
              onClick: () => {
                const targetId = `${target}-${region}`
                const go = () => {
                  const scope = document.querySelector(`[data-region="${region}"]`)
                  const node = scope?.querySelector(`#${targetId}`) || document.getElementById(targetId) || scope?.querySelector(`#${target}`) || document.getElementById(target)
                  if (node) node.scrollIntoView({ block: 'nearest' })
                }
                if (target === 'cb-rewrite') onGoToRewrite(go)
                else go()
              }
            },
            h('span', { className: 'cb-metric-label' }, t(labelKey)),
            h('strong', { style: { fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tone ? T_TEXT : T_MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, val)))),
          h('div', { id: `cb-account-current-${region}`, className: 'cb-acct-card cb-acct-current' },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingBottom: 12, borderBottom: '1px solid var(--cb-border-subtle)' } },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('strong', { style: { fontSize: 13.5, fontWeight: 600, color: T_TEXT } }, t('accountOverviewTitle')),
                noDefaultHere ? null : currentAccount && currentAccount.exhaustedUntil
                  ? h(Chip, { tone: 'warn', dot: true }, translate(t, 'accountExhausted', { time: formatTime(currentAccount.exhaustedUntil) }))
                  : h(Chip, { tone: 'brand', dot: true }, t('accountSelected')),
                noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountDefaultAccount')),
                noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountReadOnly'))),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
                h('button', { type: 'button', disabled: !!action || !!maintBusy || Object.values(quotaBusy).some(Boolean) || dirty || readOnly || !!accountState.storageError, className: 'cb-btn cb-btn-primary cb-btn-sm', onClick: refreshAll, title: t('quotaRefreshAllNote') }, Object.values(quotaBusy).some(Boolean) ? t('quotaLoading') : t('quotaRefresh')),
                h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!accountState.storageError, className: 'cb-btn cb-btn-sm', onClick: () => runMaintenance('checkin', { all: true }) }, maintBusy === 'checkin' ? t('checkinBusy') : t('checkinAll')),
                h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!accountState.storageError, className: 'cb-btn cb-btn-sm', onClick: () => runMaintenance('keepalive', { all: true }) }, maintBusy === 'keepalive' ? t('keepaliveBusy') : t('keepaliveAll')),
                cliRuntime === 'native' ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: revealCliPath }, t('accountPickProgram')) : null)),
            noDefaultHere
              ? h('span', { style: { fontSize: 12.5, color: T_MUTED, lineHeight: 1.5 } }, t('accountDefaultEmpty'))
              : h(React.Fragment, null,
                h('div', { className: 'cb-acct-grid' },
                  h('div', { style: { display: 'grid', gap: 10, minWidth: 0 } },
                    h('div', { style: { display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 } },
                      h(AvatarBadge, { name: currentDisplayName, tone: currentIdentity?.present && currentIdentityCode === '' ? 'ok' : 'brand' }),
                      h('div', { style: { display: 'grid', gap: 5, minWidth: 0, flex: 1 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                          h('strong', { style: { fontSize: 16.5, fontWeight: 700, color: T_TEXT, lineHeight: 1.25 } }, currentDisplayName),
                          currentIdentity?.present && currentIdentityCode === '' ? h(Chip, { tone: 'ok', dot: true }, t('accountStatusSignedIn')) : null,
                          currentAccount && renamingId === currentAccount.id
                            ? h(InlineRename, {
                              compact: true,
                              value: renameDraft,
                              onChange: setRenameDraft,
                              onSave: async () => {
                                if (!renameDraft.trim() || action || readOnly) return
                                const ok = await runAccountAction('rename', currentAccount.id, { label: renameDraft.trim() })
                                if (ok && mountedRef.current) { setRenamingId(''); setRenameDraft('') }
                              },
                              onCancel: () => { setRenamingId(''); setRenameDraft('') },
                              placeholder: currentAccount.label,
                              ariaLabel: t('accountLabel'),
                              saveLabel: t('renameSaveBtn'),
                              cancelLabel: t('renameCancelBtn'),
                              disabled: !!action || readOnly
                            })
                            : currentAccount
                              ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm cb-btn-ghost', disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(currentAccount.id); setRenameDraft(currentAccount.label || '') } }, t('renameBtn'))
                              : null),
                        currentIdentity?.present && currentIdentityCode === ''
                          ? h('span', { className: 'cb-mono', style: { fontSize: 12, color: T_MUTED } },
                              `${currentIdentity.uid ? currentIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${currentIdentity.expiresAt ? formatTime(currentIdentity.expiresAt) : t('sizeUnknown')}`)
                          : identityLine(currentIdentity, currentIdentityCode))),
                    maintBadgeLine(currentKey),
                    !currentSignedIn && currentAccount?.loginCommand ? h('div', { style: { display: 'grid', gap: 8 } },
                      h('code', { className: 'cb-input cb-mono', style: { padding: '7px 10px', overflowWrap: 'anywhere', fontSize: 11.5 } }, currentAccount.loginCommand),
                      h('button', { type: 'button', className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' }, onClick: () => copyLoginCommand(currentAccount.loginCommand) }, t('copyLogin'))) : null),
                  h('div', { style: { display: 'grid', gap: 6, justifyItems: 'stretch', minWidth: 0 } },
                    creditPanel(currentKey, { showPackages: true }),
                    quotaNoteLine(currentKey))),
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--cb-border-subtle)', fontSize: 12, color: T_MUTED } },
                  usageLine(currentAccount || { usage: accountState.defaultUsage || usageSummary }),
                  currentAccount ? lastUsedLine(currentAccount) : null))),
          multiSupported && otherRows.length ? h('div', { id: `cb-account-list-${region}`, className: 'cb-acct-list-card' }, otherRows) : null,
          multiSupported ? h('div', { id: `cb-account-add-${region}`, className: 'cb-acct-card' },
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
              h('strong', { style: { fontSize: 13.5, fontWeight: 600, color: T_TEXT } }, t('accountAddTitle')),
              addStep ? null : h('button', { type: 'button', className: 'cb-btn cb-btn-primary cb-btn-sm', disabled: !!action || dirty || readOnly || !!accountState.storageError, onClick: addAccount }, t('accountAdd'))),
            addStep ? h('div', { style: { display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid var(--cb-border-subtle)' } },
              h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginStart')),
              addCommand ? h('code', { className: 'cb-input cb-mono', style: { padding: '8px 10px', overflowWrap: 'anywhere', fontSize: 12 } }, addCommand) : h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginGenerating')),
              h('div', { style: rowStyle },
                addCommand ? h('button', { type: 'button', className: 'cb-btn cb-btn-sm', onClick: () => copyLoginCommand(addCommand) }, t('copyLogin')) : null,
                h('button', { type: 'button', className: 'cb-btn cb-btn-primary cb-btn-sm', disabled: !!action || readOnly || !pendingAdd || !addCommand, onClick: confirmAccountLogin }, t('accountLoginDone')),
                h('button', { type: 'button', className: 'cb-btn cb-btn-ghost cb-btn-sm', disabled: !!action || readOnly, onClick: cancelAdd }, t('accountLoginCancel')))) : null) : null,
          multiSupported ? h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary' },
              t('accountGuide'),
              h(Hint, { label: t('hintShow') }, [t('accountGuideSteps'), t('accountGuideErrors')].join(' ')),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
            h('div', { className: 'cb-details-body', style: { paddingTop: 10 } },
              /^https:\/\//iu.test(t('accountGuideUrl')) ? h(SafeExternalLink, { href: t('accountGuideUrl'), style: { fontSize: 12.5, justifySelf: 'start' } }, `${t('accountGuideLink')} ↗`) : null)) : null))
    })
