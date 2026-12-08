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
      const quotaAsked = React.useRef(null)
      const quotaSeq = React.useRef({})

      const nextQuotaSeq = (key) => {
        const next = (quotaSeq.current[key] || 0) + 1
        quotaSeq.current[key] = next
        return next
      }

      const clearAccountUiCache = (id) => {
        if (!id) return
        quotaAsked.current?.delete(id)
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
        if (!snapshotReady || activeRegion === false) return
        if (!active || !accountState) return
        if (!quotaAsked.current) quotaAsked.current = new Set()
        const rows = (region === 'intl' ? [] : [{ id: null, pathError: false }])
          .concat((accountState.accounts || []).map((account) => ({ id: account.id, pathError: account.pathError === true })))
        const pending = rows.filter((row) => !row.pathError && !quotaAsked.current.has(row.id || 'legacy'))
        if (!pending.length) return
        for (const row of pending) quotaAsked.current.add(row.id || 'legacy')
        loadBalances(pending)
      }, [snapshotReady, activeRegion, region, actionUrl, active, accountState])

      if (!accountState) return null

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
          if (!prepared) { setAddStep(''); setPendingAdd('') }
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
          if (row?.credentialsPresent) { showOk(t('accountAdded')); setAddStep(''); setPendingAdd('') }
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
        const seq = nextQuotaSeq(key)
        setQuotaBusy((current) => ({ ...current, [key]: true })); clearNotice()
        setQuotaNotes((current) => ({ ...current, [key]: null }))
        try {
          const response = await fetchBounded(actionUrl, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' },
            body: JSON.stringify({ action: name, accountId: accountId ?? null }), cache: 'no-store'
          }, 25000)
          const result = await response.json()
          if (!mountedRef.current || quotaSeq.current[key] !== seq) return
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
          if (mountedRef.current && quotaSeq.current[key] === seq) showError(t('quotaFailed'))
        } finally {
          if (mountedRef.current) setQuotaBusy((current) => { const next = { ...current }; delete next[key]; return next })
        }
      }

      const ACCT = {
        card: { border: `1px solid ${T_LINE}`, borderRadius: 8, overflow: 'hidden', minWidth: 0 },
        head: { display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', borderBottom: `1px solid ${T_LINE}`, flexWrap: 'wrap' },
        title: { fontSize: 13.5, fontWeight: 600, letterSpacing: '-.01em', color: T_TEXT, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        body: { padding: '12px 14px 14px', display: 'grid', gap: 10 },
        meta: { fontSize: 12, color: T_MUTED }
      }

      const creditPackages = (key, align = 'end') => {
        const bal = balances[key]
        if (!bal || !bal.available) return null
        const qBusy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const packages = bal.packages ?? []
        const side = align === 'end' ? 'right' : 'left'
        if (!packages.length) return h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: side } }, t('quotaEmpty'))
        return h('details', { style: { width: '100%' } },
          h('summary', { style: { cursor: 'pointer', fontSize: 12, color: T_MUTED, textAlign: side } }, translate(t, 'quotaPackages', { count: packages.length })),
          h('div', { style: { display: 'grid', gap: 4, marginTop: 6 } },
            ...packages.map((item, index) => {
              const pTotal = Number(item.total) || 0
              const pRemain = Math.max(0, Number(item.remain) || 0)
              const pPct = pTotal > 0 ? Math.min(100, Math.round((pRemain / pTotal) * 100)) : 0
              const expMs = item.expireAt ? (typeof item.expireAt === 'number' ? item.expireAt : Date.parse(item.expireAt)) : NaN
              const daysLeft = Number.isFinite(expMs) ? Math.ceil((expMs - Date.now()) / 86400000) : null
              const expUrgent = daysLeft !== null && daysLeft <= 7
              return h('div', { key: (item.name || 'pkg') + index, style: { display: 'grid', gap: 4, fontSize: 12, color: T_MUTED, borderTop: `1px solid ${T_LINE}`, paddingTop: 6 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('span', { style: { color: T_TEXT, fontWeight: 500 } }, item.name),
                  h('span', { style: { fontVariantNumeric: 'tabular-nums' } }, pRemain + ' / ' + pTotal),
                  Number.isFinite(expMs) ? h('span', { style: { color: expUrgent ? T_WARN : T_MUTED, fontWeight: expUrgent ? 600 : 400 } },
                    translate(t, 'quotaExpire', { time: formatTime(expMs) }) + (daysLeft !== null && daysLeft >= 0 ? translate(t, 'quotaDaysLeft', { days: daysLeft }) : '')) : null),
                pTotal > 0 ? h('div', { style: { height: 4, borderRadius: 2, background: T_SOFT, overflow: 'hidden' } },
                  h('div', { style: { width: `${pPct}%`, height: '100%', borderRadius: 2, background: pPct < 10 ? T_DANGER : pPct < 30 ? T_WARN : T_ACCENT } })) : null)
            }),
            bal.source === 'device' ? h('button', { type: 'button', disabled: qBusy, style: { ...buttonStyle, justifySelf: 'start', marginTop: 4 }, onClick: () => quotaAction('quotaDisconnect', accountId) }, t('quotaDisconnect')) : null))
      }

      const creditPanel = (key, { showPackages = true } = {}) => {
        const bal = balances[key]
        const qBusy = quotaBusy[key] === true
        const accountId = key === 'legacy' ? null : key
        const safeOfficialHome = typeof bal?.officialHome === 'string' && /^https:\/\//iu.test(bal.officialHome) ? bal.officialHome : officialHome
        const official = h(SafeExternalLink, { href: safeOfficialHome, style: { fontSize: 12, color: T_BRAND, textDecoration: 'none', whiteSpace: 'nowrap' } }, `${t('openHome')} ↗`)
        if (!bal) return h('div', { 'aria-label': t('quotaLoading'), style: { display: 'grid', gap: 6, width: '100%', minWidth: 160 } },
          h(Skeleton, { height: 28 }),
          h(Skeleton, { height: 8, width: '72%' }))
        if (!bal.available) {
          const url = quotaUrls[key]
          const identityExplains = key === 'legacy' && String(bal.code ?? '').startsWith('CLI_CREDENTIAL_')
          const regionHostRe = region === 'intl' ? /(?:^|\.)(?:workbuddy|codebuddy)\.ai$/iu : /(?:^|\.)(?:workbuddy|codebuddy)\.cn$/iu
          let foreignLink = false
          if (url) {
            try { foreignLink = !regionHostRe.test(new URL(String(url)).hostname) } catch { foreignLink = true }
          }
          return h('div', { style: { display: 'grid', gap: 6, justifyItems: 'end', maxWidth: 360 } },
            identityExplains ? null : h('span', { style: { fontSize: 12, color: T_MUTED, textAlign: 'right' } }, guidance(bal.code ?? 'QUOTA_NOT_AUTHORIZED') || t('quotaNotAuthorized')),
            url ? h('div', { style: { display: 'grid', gap: 6, justifyItems: 'end' } },
              h('code', { style: { overflowWrap: 'anywhere', fontSize: 11.5, textAlign: 'right' } }, url),
              foreignLink ? h('span', { style: { fontSize: 11.5, color: T_WARN, textAlign: 'right' } }, t('quotaAuthForeignRegion')) : null,
              h('div', { style: rowStyle },
                h('button', { type: 'button', disabled: qBusy, style: buttonStyle, onClick: async () => { try { await navigator.clipboard.writeText(url); showOk(t('copied')) } catch { showError(t('quotaFailed')) } } }, t('copyAuthLink')),
                h('button', { type: 'button', disabled: qBusy, style: buttonStyle, onClick: () => quotaAction('quotaPoll', accountId) }, qBusy ? t('saving') : t('quotaCompleteAuth')))) : null,
            h('div', { style: rowStyle },
              url ? null : h('button', { type: 'button', disabled: qBusy, style: buttonStyle, onClick: () => quotaAction('quotaStart', accountId) }, qBusy ? t('saving') : t('quotaAuthorize')),
              official))
        }
        const qTotal = Number(bal.total) || 0
        const qRemain = Math.max(0, Number(bal.remain) || 0)
        const qPct = qTotal > 0 ? Math.min(100, Math.round((qRemain / qTotal) * 100)) : 0
        const barBg = qPct < 10 ? T_DANGER : qPct < 30 ? T_WARN : T_ACCENT
        return h('div', { style: { display: 'grid', gap: 9, width: '100%', minWidth: 0 } },
          h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', width: '100%' } },
            h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 } },
              h('span', { style: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 23, fontWeight: 600, color: T_TEXT, fontVariantNumeric: 'tabular-nums', letterSpacing: '-.025em', lineHeight: 1.1 } }, String(bal.remain ?? 0)),
              h('span', { style: { fontSize: 11.5, color: T_MUTED } }, `${t('quotaUnit')} · ${t('quotaRemain')}`)),
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, color: T_MUTED, fontVariantNumeric: 'tabular-nums', flexWrap: 'wrap' } },
              h('span', null, `${t('quotaTotal')} `, h('strong', { style: { color: T_TEXT, fontWeight: 500 } }, String(bal.total ?? 0))),
              h('span', { style: { opacity: .45 } }, '/'),
              h('span', null, `${t('quotaUsed')} `, h('strong', { style: { color: T_TEXT, fontWeight: 500 } }, String(bal.used ?? 0))))),
          qTotal > 0 ? h('div', { title: `${qPct}%`, style: { width: '100%', height: 5, borderRadius: 3, background: T_SOFT, overflow: 'hidden' } },
            h('div', { style: { width: `${qPct}%`, height: '100%', borderRadius: 3, background: barBg, transition: 'width .2s ease-out' } })) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', width: '100%' } },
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
        try { await navigator.clipboard.writeText(command); showOk(t('copiedLoginCommand')) } catch { showInfo(t('loginHelp')) }
      }

      const accountRows = Array.isArray(accountState.accounts) ? accountState.accounts : []
      const currentAccount = accountRows.find((item) => item.id === (accountState.selectedId ?? null)) ?? null
      const currentSignedIn = currentAccount ? currentAccount.credentialsPresent === true : false
      const currentKey = currentAccount ? currentAccount.id : 'legacy'
      const currentLabel = currentAccount ? (currentAccount.identity?.nickname || currentAccount.label) : (region === 'intl' ? '—' : t('accountDefaultAccount'))
      const currentIdentity = currentAccount ? currentAccount.identity : accountState.defaultLogin
      const currentIdentityCode = currentAccount ? currentAccount.identityCode : accountState.defaultLogin?.code
      const signedInCount = (region === 'intl' ? 0 : (accountState.defaultLogin?.present && accountState.defaultLogin?.code === '' ? 1 : 0)) + accountRows.filter((item) => item.credentialsPresent).length
      const noDefaultHere = region === 'intl' && !currentAccount
      const currentBalance = balances[currentKey]
      const pendingRow = pendingAdd ? accountRows.find((item) => item.id === pendingAdd) ?? null : null
      const addCommand = pendingRow?.loginCommand || ''
      const rotationOn = (rotation ?? 'off') === 'quota'

      const summaryCells = [
        ['cb-account-current', 'accountSummaryCurrent', currentLabel, true],
        ['cb-account-list', 'accountSummarySigned', `${signedInCount} / ${accountRows.length + (region === 'intl' ? 0 : 1)}`, true],
        ['cb-account-current', 'quotaRemain', !noDefaultHere && currentBalance?.available ? translate(t, 'accountCreditsLeft', { credits: currentBalance.remain ?? 0 }) : '—', !noDefaultHere && Boolean(currentBalance?.available)],
        ['cb-rewrite', 'accountSummaryRotation', rotationOn ? t('accountOn') : t('accountOff'), rotationOn]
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
        if (region !== 'intl' && everyday?.present && everyday.code === '') targets.push(null)
        for (const account of accountRows) if (account.credentialsPresent === true) targets.push(account.id)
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
        creditPanel(key, { showPackages: false }),
        quotaNoteLine(key),
        h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' } }, buttons))

      const rowBlock = (key, title, statusText, detail, buttons, withCredits = true, rowIdentity = null, rowIdentityCode = '') => {
        const cleanSigned = rowIdentity?.present && rowIdentityCode === ''
        return h('div', {
          key,
          style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', alignItems: 'start', gap: 18, padding: '14px', borderTop: `1px solid ${T_LINE}` }
        },
          h('div', { style: { display: 'grid', gap: 8, minWidth: 0 } },
            cleanSigned
              ? h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                  h('strong', { style: { fontSize: 16, fontWeight: 700, color: T_TEXT, lineHeight: 1.3 } }, rowIdentity.nickname || title),
                  h(Chip, { tone: 'ok' }, t('accountStatusSignedIn'))),
                h('span', { style: { fontSize: 12, color: T_MUTED, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } },
                  `${rowIdentity.uid ? rowIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${rowIdentity.expiresAt ? formatTime(rowIdentity.expiresAt) : t('sizeUnknown')}`))
              : h('strong', { style: ACCT.title }, title),
            statusText ? h('span', { style: ACCT.meta }, statusText) : null,
            detail,
            maintBadgeLine(key),
            withCredits && balances[key]?.available ? creditPackages(key, 'start') : null),
          withCredits
            ? creditActions(key, buttons)
            : h('div', { style: { display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' } }, buttons))
      }

      const otherRows = []
      if (currentAccount && region !== 'intl') {
        const defId = accountState.defaultLogin
        const defClean = defId?.present && defId.code === ''
        otherRows.push(rowBlock('legacy', t('accountDefaultAccount'),
          accountState.defaultAccountId ? (defId?.present ? null : t('accountNoCredential')) : t('accountDefaultEmpty'),
          h(React.Fragment, null,
            !defClean && defId?.present ? identityLine(defId, defId.code) : null),
          [h('button', { key: 'use', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly || !!accountState.storageError, onClick: () => runAccountAction('select', null) }, t('accountUse'))],
          true, defId, defId?.code ?? ''))
      }
      for (const account of accountRows) {
        if (currentAccount && account.id === currentAccount.id) continue
        if (addStep && pendingAdd === account.id) continue
        const signedIn = account.credentialsPresent === true
        const cleanSigned = signedIn && account.identity?.present && (account.identityCode ?? '') === ''
        const buttons = [h('button', { key: 'use', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly || account.pathError, onClick: () => runAccountAction('select', account.id) }, t('accountUse'))]
        if (renamingId === account.id) {
          const commitRename = async () => {
            if (!renameDraft.trim() || action || readOnly) return
            const ok = await runAccountAction('rename', account.id, { label: renameDraft.trim() })
            if (ok && mountedRef.current) { setRenamingId(''); setRenameDraft('') }
          }
          buttons.push(h(InlineRename, {
            key: 'rename-form',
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
          buttons.push(h('button', { key: 'rename', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(account.id); setRenameDraft(account.label || '') } }, t('renameBtn')))
        }
        if (confirmAccountRemoval === account.id) {
          buttons.push(h('button', { key: 'confirm', type: 'button', style: dangerButtonStyle, disabled: !!action || readOnly, onClick: () => runAccountAction('remove', account.id) }, t('accountConfirmRemove')))
          buttons.push(h('button', { key: 'cancel', type: 'button', style: buttonStyle, onClick: () => setConfirmAccountRemoval('') }, t('accountCancel')))
        } else {
          buttons.push(h('button', { key: 'remove', type: 'button', style: buttonStyle, disabled: !!action || dirty || readOnly || account.activeCalls > 0, onClick: () => { setRenamingId(''); setRenameDraft(''); setConfirmAccountRemoval(account.id) } }, t('accountRemove')))
        }
        otherRows.push(rowBlock(account.id, account.identity?.nickname || account.label,
          account.exhaustedUntil ? translate(t, 'accountExhausted', { time: formatTime(account.exhaustedUntil) }) : signedIn ? null : rowStatus(account),
          h(React.Fragment, null,
            signedIn && !cleanSigned ? identityLine(account.identity, account.identityCode) : null,
            signedIn ? null : h('div', { style: { display: 'grid', gap: 8 } },
              h('button', { type: 'button', style: { ...buttonStyle, justifySelf: 'start' }, disabled: !!action || dirty || readOnly || account.pathError, onClick: () => runAccountAction('prepareLogin', account.id) }, t('accountPrepare')),
              account.loginCommand ? h('code', { style: { overflowWrap: 'anywhere', fontSize: 12 } }, account.loginCommand) : null,
              account.loginCommand ? h('button', { type: 'button', style: { ...buttonStyle, justifySelf: 'start' }, onClick: () => copyLoginCommand(account.loginCommand) }, t('copyLogin')) : null)),
          buttons, signedIn, signedIn ? account.identity : null, account.identityCode ?? ''))
      }

      return h(SettingsSection, { active: active ? 'accounts' : '', group: 'accounts', style: sectionStyle(), 'aria-label': t('accountsTitle') },
        h(SectionHeading, { kind: 'accounts', hint: h(Hint, { label: t('hintShow') }, [t('accountValidation'), t('accountPrivacy')].join(' ')) }, t('accountsTitle')),
        h('p', { style: { margin: '-4px 0 0', fontSize: 12.5, color: T_MUTED, lineHeight: 1.5, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
          h('span', null, t('accountNote')),
          cliRuntime === 'native' ? h(Hint, { label: t('hintShow') }, t('accountNativeNotice')) : null),
        accountState.storageError ? h('p', { role: 'alert' }, t('accountStoreError')) : null,
        accountError ? h('div', { role: 'alert', style: { padding: '9px 12px', borderRadius: 6, border: '1px solid rgba(220,38,38,.32)', background: 'rgba(220,38,38,.06)', fontSize: 12.5, color: T_TEXT, display: 'grid', gap: 4 } },
          h('strong', null, translate(t, 'accountErrorTitle', { code: accountError })),
          guidance(accountError) ? h('span', { style: { color: T_MUTED } }, guidance(accountError)) : null) : null,
        !accountState.supported ? h(Notice, null, t('accountUnsupported')) : h(React.Fragment, null,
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
            h('span', { style: { fontSize: 11.5, color: T_MUTED } }, t(labelKey)),
            h('strong', { style: { fontSize: 13.5, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: tone ? T_TEXT : T_MUTED, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, val)))),
          h('div', { id: `cb-account-current-${region}`, style: ACCT.card },
            h('div', { style: ACCT.head },
              h(Icon, { kind: 'accounts', size: 15 }),
              h('strong', { style: ACCT.title }, t('accountOverviewTitle')),
              noDefaultHere ? null : currentAccount && currentAccount.exhaustedUntil
                ? h(Chip, { tone: 'plain' }, translate(t, 'accountExhausted', { time: formatTime(currentAccount.exhaustedUntil) }))
                : h(Chip, { tone: 'brand' }, t('accountSelected')),
              noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountDefaultAccount')),
              noDefaultHere || currentAccount ? null : h(Chip, { tone: 'plain' }, t('accountReadOnly')),
              h('span', { style: { flex: 1, minWidth: 8 } }),
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('button', { type: 'button', disabled: !!action || !!maintBusy || Object.values(quotaBusy).some(Boolean) || dirty || readOnly || !!accountState.storageError, style: primaryButtonStyle, onClick: refreshAll, title: t('quotaRefreshAllNote') }, Object.values(quotaBusy).some(Boolean) ? t('quotaLoading') : t('quotaRefresh')),
                h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!accountState.storageError, style: buttonStyle, onClick: () => runMaintenance('checkin', { all: true }) }, maintBusy === 'checkin' ? t('checkinBusy') : t('checkinAll')),
                h('button', { type: 'button', disabled: !!action || !!maintBusy || dirty || readOnly || !!accountState.storageError, style: buttonStyle, onClick: () => runMaintenance('keepalive', { all: true }) }, maintBusy === 'keepalive' ? t('keepaliveBusy') : t('keepaliveAll')),
                cliRuntime === 'native' ? h('button', { type: 'button', style: buttonStyle, onClick: revealCliPath }, t('accountPickProgram')) : null)),
            noDefaultHere
              ? h('div', { style: { ...ACCT.body, gridTemplateColumns: '1fr' } },
                h('span', { style: { fontSize: 12.5, color: T_MUTED, lineHeight: 1.5 } }, t('accountDefaultEmpty')))
              : h(React.Fragment, null,
                h('div', { style: { ...ACCT.body, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, alignItems: 'start', boxShadow: `inset 2px 0 0 ${T_BRAND}` } },
                  h('div', { style: { display: 'grid', gap: 10, minWidth: 0 } },
                    h('div', { style: { display: 'grid', gap: 6, minWidth: 0 } },
                      h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                        h('strong', { style: { fontSize: 16, fontWeight: 700, color: T_TEXT, lineHeight: 1.3 } }, (currentIdentity?.present && currentIdentityCode === '' && currentIdentity.nickname) ? currentIdentity.nickname : currentLabel),
                        currentIdentity?.present && currentIdentityCode === '' ? h(Chip, { tone: 'ok' }, t('accountStatusSignedIn')) : null,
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
                            ? h('button', { type: 'button', style: { ...buttonStyle, padding: '2px 8px', fontSize: 11.5 }, disabled: !!action || dirty || readOnly, onClick: () => { setConfirmAccountRemoval(''); setRenamingId(currentAccount.id); setRenameDraft(currentAccount.label || '') } }, t('renameBtn'))
                            : null),
                      currentIdentity?.present && currentIdentityCode === ''
                        ? h('span', { style: { fontSize: 12, color: T_MUTED, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' } },
                          `${currentIdentity.uid ? currentIdentity.uid.slice(0, 8) : t('sizeUnknown')} · ${t('validUntilLabel')} ${currentIdentity.expiresAt ? formatTime(currentIdentity.expiresAt) : t('sizeUnknown')}`)
                        : identityLine(currentIdentity, currentIdentityCode)),
                    maintBadgeLine(currentKey),
                    balances[currentKey]?.available ? creditPackages(currentKey, 'start') : null,
                    !currentSignedIn && currentAccount?.loginCommand ? h('div', { style: { display: 'grid', gap: 8, marginTop: 2 } },
                      h('code', { style: { overflowWrap: 'anywhere', fontSize: 12 } }, currentAccount.loginCommand),
                      h('button', { type: 'button', style: { ...buttonStyle, justifySelf: 'start' }, onClick: () => copyLoginCommand(currentAccount.loginCommand) }, t('copyLogin'))) : null),
                  h('div', { style: { display: 'grid', gap: 6, justifyItems: 'stretch', minWidth: 0 } },
                    creditPanel(currentKey, { showPackages: false }),
                    quotaNoteLine(currentKey))),
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderTop: `1px solid ${T_LINE}`, fontSize: 12, color: T_MUTED } },
                  usageLine(currentAccount || { usage: accountState.defaultUsage || usageSummary }),
                  currentAccount ? lastUsedLine(currentAccount) : null)),
            otherRows.length ? h('div', { id: `cb-account-list-${region}` }, otherRows) : null),
          h('div', { id: `cb-account-add-${region}`, style: ACCT.card },
            h('div', { style: ACCT.head },
              h('strong', { style: ACCT.title }, t('accountAddTitle')),
              h('span', { style: { flex: 1, minWidth: 8 } }),
              addStep ? null : h('button', { type: 'button', style: primaryButtonStyle, disabled: !!action || dirty || readOnly || !!accountState.storageError, onClick: addAccount }, t('accountAdd'))),
            addStep ? h('div', { style: { ...ACCT.body, gap: 8 } },
              h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginStart')),
              addCommand ? h('code', { style: { overflowWrap: 'anywhere', fontSize: 12 } }, addCommand) : h('span', { style: { fontSize: 12.5, color: T_MUTED } }, t('accountLoginGenerating')),
              h('div', { style: { ...rowStyle, padding: 0, gap: 8 } },
                addCommand ? h('button', { type: 'button', style: buttonStyle, onClick: () => copyLoginCommand(addCommand) }, t('copyLogin')) : null,
                h('button', { type: 'button', style: primaryButtonStyle, disabled: !!action || readOnly || !pendingAdd || !addCommand, onClick: confirmAccountLogin }, t('accountLoginDone')),
                h('button', { type: 'button', style: buttonStyle, disabled: !!action || readOnly, onClick: cancelAdd }, t('accountLoginCancel')))) : null),
          h('details', { style: { border: `1px solid ${T_LINE}`, borderRadius: 8, padding: '10px 14px', background: T_SUBTLE } },
            h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', listStyle: 'none', color: T_TEXT } },
              t('accountGuide'),
              h(Hint, { label: t('hintShow') }, [t('accountGuideSteps'), t('accountGuideErrors')].join(' ')),
              h('span', { className: 'cb-caret', style: { marginLeft: 'auto', fontSize: 11, color: T_MUTED } }, '▶')),
            h('div', { style: { marginTop: 10, display: 'grid', gap: 8 } },
              /^https:\/\//iu.test(t('accountGuideUrl')) ? h(SafeExternalLink, { href: t('accountGuideUrl'), style: { color: T_BRAND, textDecoration: 'none', fontSize: 12.5, justifySelf: 'start' } }, `${t('accountGuideLink')} ↗`) : null))))
    })
