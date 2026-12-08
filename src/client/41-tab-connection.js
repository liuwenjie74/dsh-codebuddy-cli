    // 连接与默认配置页签：负责 CLI 安装探测、网络连通性诊断、行为开关与高级连接参数
    const ConnectionTab = React.memo(function ConnectionTab({
      active, region, t, snapshotReady, readOnly, dirty, busy, rewriteBusy, captureBusy, prefBusy, prefBusyKey,
      checking, netProbeBusy, netProbe, action, draft, status, edit, setDraft, setDirty, clearNotice,
      save, saveRewrite, saveCapture, savePref, setup, checkCli, probeNetwork, copyLogin,
      onRotationChange, guidance
    }) {
      const cliCheck = status?.cliCheck
      const setupInfo = status?.setup
      const catalog = status?.catalog
      const lastCall = status?.usage?.lastCall
      const models = Array.isArray(catalog?.models) ? catalog.models : []
      const hiddenModels = React.useMemo(
        () => new Set(Array.isArray(status?.modelPreferences?.hidden) ? status.modelPreferences.hidden : []),
        [status?.modelPreferences?.hidden]
      )
      const selectedModel = models.find((item) => item.id === (draft.model || catalog?.currentModelId))
      const efforts = selectedModel?.efforts ?? []
      const rotationOn = (status?.rotation ?? 'off') === 'quota'
      const setupState = setupInfo?.state
      const cliState = cliCheck?.state === 'available'
        ? translate(t, 'cliAvailable', { version: cliCheck.version })
        : cliCheck?.state === 'unavailable' ? translate(t, 'cliUnavailable', { code: cliCheck.code }) : t('notChecked')
      const cliExecutablePath = cliCheck?.path
        ? (String(cliCheck.path).length > 38 ? '…' + String(cliCheck.path).slice(-36) : String(cliCheck.path))
        : t('sizeUnknown')
      // 悬停 title 展示脱敏后的完整可执行路径，既便于确认安装位置又不泄露本机操作系统用户名
      const cliExecutableTitle = cliCheck?.path
        ? String(cliCheck.path)
            .replace(/([A-Za-z]:\\Users\\)([^\\/\s"'<>|]+)/giu, '$1<user>')
            .replace(/(\/(?:Users|home)\/)([^/\s"'<>|]+)/gu, '$1<user>')
        : cliExecutablePath
      // 优先消费服务端下发的官方安装指引地址，安全回退按区域匹配
      const guideUrl = (typeof status?.installationGuide === 'string' && /^https:\/\//iu.test(status.installationGuide))
        ? status.installationGuide
        : (region === 'intl' ? 'https://www.codebuddy.ai/docs/cli/quickstart' : 'https://www.codebuddy.cn/docs/cli/installation')
      const installDiag = setupInfo?.installDiagnostics
      const setupHasError = setupState === 'error' && (setupInfo?.message || installDiag)

      const label = (key, control, hintText = '') => h('label', { key, style: fieldRowStyle },
        h('span', { style: fieldLabelStyle }, t(key)),
        h('div', { style: hintText ? { ...fieldValueStyle, display: 'grid', gap: 4 } : fieldValueStyle },
          control,
          hintText ? h('span', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45 } }, hintText) : null))
      const textInput = (key, valueType = 'text', extra = {}) => label(key, h('input', {
        type: valueType, value: draft[key] ?? '',
        disabled: busy || !!action || readOnly,
        onChange: (event) => edit(key, event.target.value),
        spellCheck: false, style: inputStyle(), ...extra
      }))

      return h(React.Fragment, null,
        h(SettingsSection, { active: active ? 'connection' : '', group: 'connection', style: sectionStyle(), 'aria-label': t('quickSetup') },
          h(SectionHeading, {
            kind: 'connection',
            hint: h(Hint, { label: t('hintShow') }, [t('setupNote'), t('cliCheckNote')].join(' ')),
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(Chip, { tone: cliCheck?.state === 'available' ? 'ok' : 'plain' }, setupState === 'installing' ? t('installing') : setupState === 'detecting' ? t('detecting') : cliState),
              h('button', { type: 'button', disabled: netProbeBusy || !!action || !snapshotReady, onClick: probeNetwork, style: buttonStyle }, t(netProbeBusy ? 'probeNetworkBusy' : 'probeNetworkBtn')),
              h('button', { type: 'button', disabled: checking || !!action || dirty || !snapshotReady, onClick: checkCli, style: buttonStyle }, checking ? t('inspectBusy') : t('inspect')),
              h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: setup, style: primaryButtonStyle }, action === 'setup' ? t('setupBusy') : t('setup')))
          }, t('quickSetup')),
          h('div', { className: 'cb-metric-strip' },
            h('div', { className: 'cb-metric-item' },
              h('div', { style: { fontSize: 11.5, color: T_MUTED } }, t('cliExecutable')),
              h('code', { title: cliExecutableTitle, style: { fontSize: 12.5, display: 'block', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, cliExecutablePath)),
            h('div', { className: 'cb-metric-item' },
              h('div', { style: { fontSize: 11.5, color: T_MUTED } }, t('cliVersionLabel')),
              h('code', { style: { fontSize: 12.5, display: 'block', marginTop: 2 } }, cliCheck?.version || t('sizeUnknown'))),
            h('div', { className: 'cb-metric-item' },
              h('div', { style: { fontSize: 11.5, color: T_MUTED } }, t('lastCheckedLabel')),
              h('code', { style: { fontSize: 12.5, display: 'block', marginTop: 2 } }, cliCheck?.checkedAt ? formatTime(cliCheck.checkedAt) : t('sizeUnknown')))),
          setupHasError ? h('div', { role: 'alert', 'data-setup-diagnostics': '1', style: { display: 'grid', gap: 4, padding: '9px 12px', borderRadius: 6, fontSize: 12.5, border: '1px solid rgba(220,38,38,.32)', background: 'rgba(220,38,38,.06)', color: T_TEXT } },
            setupInfo?.message ? h('strong', null, setupInfo.message) : null,
            installDiag && (installDiag.npmErrorCode || installDiag.scriptErrorCode)
              ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'setupDiagnostics', { npm: installDiag.npmErrorCode || '-', script: installDiag.scriptErrorCode || '-' }))
              : null,
            setupInfo?.code && guidance(setupInfo.code)
              ? h('span', { style: { fontSize: 12, color: T_MUTED } }, guidance(setupInfo.code))
              : null) : null,
          netProbe ? h('div', { role: 'status', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '8px 12px', borderRadius: 6, fontSize: 12.5, border: `1px solid ${netProbe.ok ? 'rgba(22,163,74,.30)' : 'rgba(220,38,38,.32)'}`, background: netProbe.ok ? 'rgba(22,163,74,.06)' : 'rgba(220,38,38,.06)', color: T_TEXT } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', { style: { width: 6, height: 6, borderRadius: '50%', background: netProbe.ok ? T_OK : T_DANGER, flex: '0 0 auto' } }),
              h('strong', null, netProbe.ok
                ? translate(t, 'probeReachable', { ms: netProbe.elapsedMs ?? 0, status: netProbe.status || '-' })
                : translate(t, netProbe.code === 'PROBE_TIMEOUT' ? 'probeTimeout' : 'probeUnreachable', { ms: netProbe.elapsedMs ?? 0 })),
              !netProbe.ok && netProbe.message ? h('span', { style: { color: T_MUTED } }, netProbe.message) : null),
            netProbe.target ? h('code', { style: { fontSize: 11.5, color: T_MUTED } }, netProbe.target.replace(/^https?:\/\//u, '') + (netProbe.viaProxy ? ` via ${netProbe.viaProxy}` : '')) : null) : null,
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 12, color: T_MUTED } },
            h('span', null, translate(t, 'networkFacts', { proxy: status?.proxyUrl || status?.network?.proxy || t('unknown'), ca: status?.network?.caFile || t('unknown'), node: status?.network?.nodeMajor ?? '?' })),
            h(Hint, { label: t('hintShow') }, t('networkHint'))),
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 12, color: T_MUTED } },
            h('span', null, t('cliCheckNote')),
            h(SafeExternalLink, { href: guideUrl, style: { color: T_BRAND, textDecoration: 'none', whiteSpace: 'nowrap' } }, `${t('installationGuide')} ↗`)),
          region !== 'intl' ? h('details', { open: catalog?.errorCode === 'CLI_LOGIN_REQUIRED' || lastCall?.errorCode === 'CLI_AUTH_REQUIRED' || undefined, style: { border: `1px solid ${T_LINE}`, borderRadius: 6, padding: '9px 12px', background: T_SUBTLE } },
            h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 8, listStyle: 'none', color: T_TEXT } },
              t('loginTitle'),
              h('span', { className: 'cb-caret', style: { marginLeft: 'auto', fontSize: 11, color: T_MUTED } }, '▶')),
            h('div', { style: { display: 'grid', gap: 10, marginTop: 12 } },
              h(Notice, null, status?.loginCommand ? t('loginHelp') : t('loginMissing')),
              status?.loginCommand ? h(React.Fragment, null,
                h('code', { style: { ...inputStyle(), display: 'block', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, status.loginCommand),
                h('button', { type: 'button', onClick: copyLogin, style: { ...buttonStyle, justifySelf: 'start' } }, t('copyLogin'))) : null)) : null),
        h(SettingsSection, { id: `cb-rewrite-${region}`, active: active ? 'connection' : '', group: 'connection', style: sectionStyle(), 'aria-label': t('rewriteTitle') },
          h(SectionHeading, { kind: 'connection', actions: h(Chip, { tone: 'plain' }, t('autoSavedChip')) }, t('rewriteTitle')),
          h('div', { className: 'cb-stack-rows', style: { display: 'grid' } },
            h(SwitchRow, { title: t('rewriteClientNames'), subtitle: t('rewriteClientNamesToggle'), hint: h(Hint, { label: t('hintShow') }, t('rewriteClientNamesNote')), checked: draft.rewriteClientNames !== false, disabled: busy || rewriteBusy || !!action || dirty || readOnly, onChange: saveRewrite }),
            rewriteBusy ? h(Notice, null, t('saving')) : null,
            lastCall?.diagnostics?.rewrite
              ? h('div', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45, marginTop: -4 } }, translate(t, 'rewriteAudit', { hits: lastCall.diagnostics.rewrite.hits ?? 0, residual: lastCall.diagnostics.rewrite.residual ?? 0 }))
              : null,
            h(SwitchRow, { title: t('captureRequestSamples'), subtitle: t('captureRequestSamplesToggle'), hint: h(Hint, { label: t('hintShow') }, t('captureRequestSamplesNote')), checked: draft.captureRequestSamples === true, disabled: busy || captureBusy || !!action || dirty || readOnly, onChange: saveCapture }),
            captureBusy ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('imageBase64'), subtitle: t('imageBase64Toggle'), hint: h(Hint, { label: t('hintShow') }, t('imageBase64Note')), checked: draft.imageBase64 !== false, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('imageBase64', next) }),
            prefBusyKey === 'imageBase64' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('accountRotation'), subtitle: t('accountRotationToggle'), hint: h(Hint, { label: t('hintShow') }, t('accountRotationNote')), checked: rotationOn, disabled: !!action || dirty || readOnly || !!status?.accounts?.storageError, onChange: onRotationChange }),
            h(SwitchRow, { title: t('autoCheckin'), subtitle: t('autoCheckinToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoCheckinNote')), checked: draft.autoCheckin === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoCheckin', next) }),
            prefBusyKey === 'autoCheckin' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('autoTokenKeepalive'), subtitle: t('autoTokenKeepaliveToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoTokenKeepaliveNote')), checked: draft.autoTokenKeepalive === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoTokenKeepalive', next) }),
            prefBusyKey === 'autoTokenKeepalive' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('allowCliCredentialRefresh'), subtitle: t('allowCliCredentialRefreshToggle'), hint: h(Hint, { label: t('hintShow') }, t('allowCliCredentialRefreshNote')), checked: draft.allowCliCredentialRefresh === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('allowCliCredentialRefresh', next) }),
            prefBusyKey === 'allowCliCredentialRefresh' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('textStreamTitle'), subtitle: t('textStreamToggle'), checked: draft.textStreamMode === true, disabled: busy || prefBusy || !!action || dirty || readOnly, switchLabel: t('textStreamLabel'), onChange: (next) => savePref('textStreamMode', next) }),
            prefBusyKey === 'textStreamMode' ? h(Notice, null, t('saving')) : null)),
        h(SettingsDetails, { active: active ? 'connection' : '', group: 'connection', 'data-cli-advanced': '1', style: { ...sectionStyle(), display: 'block' }, 'aria-label': t('settings') },
          h('summary', { style: { cursor: 'pointer', fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', color: T_TEXT, listStyle: 'none' } },
            h(Icon, { kind: 'connection', size: 15 }),
            t('settings'),
            h(Hint, { label: t('hintShow') }, [t('modelNote'), t('timeoutHelp')].join(' ')),
            h('span', { className: 'cb-caret', style: { marginLeft: 'auto', fontSize: 11, color: T_MUTED } }, '▶')),
          h('div', { className: 'cb-stack-rows', style: { display: 'grid', gap: 4, marginTop: 12 } },
            textInput('cliPath', 'text', { 'data-cli-path': '1' }), textInput('configDir'),
            label('model', h('select', {
              value: draft.model ?? '',
              disabled: busy || !!action || readOnly,
              onChange: (event) => {
                const nextModelId = event.target.value
                const targetModel = models.find((item) => item.id === (nextModelId || catalog?.currentModelId))
                const nextEfforts = targetModel?.efforts ?? []
                setDraft((old) => {
                  const keepEffort = !old.effort || nextEfforts.some((item) => item.id === old.effort)
                  return { ...old, model: nextModelId, effort: keepEffort ? old.effort : '' }
                })
                setDirty(true)
                clearNotice()
              },
              style: { ...inputStyle(), background: 'var(--dsw-alias-background-primary, Canvas)' }
            },
              h('option', { value: '' }, catalog?.currentModelId ? `${t('followDefault')} (${catalog.currentModelId})` : t('followDefault')),
              ...models.filter((item) => !hiddenModels.has(item.id)).map((item) => h('option', { key: item.id, value: item.id }, `${item.name} (${item.id})${typeof item.multiplier === 'number' ? ` · ×${item.multiplier}` : ''}`)),
              draft.model && !models.some((item) => !hiddenModels.has(item.id) && item.id === draft.model) ? h('option', { value: draft.model }, draft.model) : null)),
            label('effort', h('select', { value: draft.effort ?? '', disabled: busy || !!action || readOnly, onChange: (event) => edit('effort', event.target.value), style: { ...inputStyle(), background: 'var(--dsw-alias-background-primary, Canvas)' } },
              h('option', { value: '' }, t('followDefault')),
              ...efforts.map((item) => h('option', { key: item.id, value: item.id }, item.name)),
              draft.effort && !efforts.some((item) => item.id === draft.effort) ? h('option', { value: draft.effort }, draft.effort) : null)),
            textInput('timeoutMs', 'number', { min: 15000, max: 600000, step: 1000 }),
            label('firstByteTimeoutField', h('input', {
              type: 'number', min: 0, max: 600000, step: 1000,
              value: draft.firstByteTimeoutMs ?? 0,
              disabled: busy || !!action || readOnly,
              onChange: (event) => edit('firstByteTimeoutMs', event.target.value),
              style: inputStyle()
            }), t('firstByteTimeoutHint')),
            label('maxConcurrency', h('input', {
              type: 'number', min: 0, max: 32, step: 1,
              value: draft.maxConcurrency ?? 0,
              disabled: busy || !!action || readOnly,
              onChange: (event) => edit('maxConcurrency', event.target.value),
              style: inputStyle()
            }), t('maxConcurrencyHint')),
            label('proxyUrlField', h('input', {
              type: 'text',
              value: draft.proxyUrl ?? '',
              placeholder: 'http://127.0.0.1:7897',
              disabled: busy || !!action || readOnly,
              onChange: (event) => edit('proxyUrl', event.target.value),
              style: inputStyle()
            }), t('proxyUrlHint')),
            h('div', { style: { ...rowStyle, paddingTop: 6 } }, h('button', { type: 'button', disabled: busy || !!action || !dirty || readOnly, onClick: save, style: primaryButtonStyle }, busy ? t('saving') : t('save'))),
            dirty ? h(Notice, null, t('saveFirst')) : null)))
    })
