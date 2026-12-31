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
      // 先对路径执行操作系统用户名脱敏，再按长度截断，确保页面可见路径与悬停提示均不泄露本机用户名
      const cliExecutableTitle = cliCheck?.path ? redactUserPath(cliCheck.path) : t('sizeUnknown')
      const cliExecutablePath = cliCheck?.path
        ? (cliExecutableTitle.length > 38 ? '…' + cliExecutableTitle.slice(-36) : cliExecutableTitle)
        : t('sizeUnknown')
      // 优先消费服务端下发的官方安装指引地址，安全回退按区域匹配
      const guideUrl = (typeof status?.installationGuide === 'string' && /^https:\/\//iu.test(status.installationGuide))
        ? status.installationGuide
        : (region === 'intl' ? 'https://www.codebuddy.ai/docs/cli/quickstart' : 'https://www.codebuddy.cn/docs/cli/installation')
      const installDiag = setupInfo?.installDiagnostics
      const setupHasError = setupState === 'error' && (setupInfo?.message || installDiag)

      const formField = (key, control, hintText = '') => h('label', { key, className: 'cb-form-item' },
        h('span', { className: 'cb-form-label' }, t(key)),
        control,
        hintText ? h('span', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45 } }, hintText) : null)
      const textInput = (key, valueType = 'text', extra = {}) => formField(key, h('input', {
        type: valueType, className: 'cb-input', value: draft[key] ?? '',
        disabled: busy || !!action || readOnly,
        onChange: (event) => edit(key, event.target.value),
        spellCheck: false, ...extra
      }))

      return h('div', {
        role: 'tabpanel',
        id: `cb-panel-${region}-connection`,
        'aria-labelledby': `cb-tab-${region}-connection`,
        hidden: !active,
        style: { display: active ? 'grid' : 'none', gap: 18, minWidth: 0 }
      },
        h(SettingsSection, { active: active ? 'connection' : '', group: 'connection', 'aria-label': t('quickSetup') },
          h(SectionHeading, {
            kind: 'connection',
            hint: h(Hint, { label: t('hintShow') }, [t('setupNote'), t('cliCheckNote')].join(' ')),
            actions: h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h(Chip, { tone: cliCheck?.state === 'available' ? 'ok' : cliCheck?.state === 'unavailable' ? 'warn' : 'plain', dot: true }, setupState === 'installing' ? t('installing') : setupState === 'detecting' ? t('detecting') : cliState),
              h('button', { type: 'button', disabled: !!action || dirty || readOnly, onClick: setup, className: 'cb-btn cb-btn-primary cb-btn-sm' }, action === 'setup' ? t('setupBusy') : t('setup')))
          }, t('quickSetup')),
          h('div', { className: 'cb-conn-env-bar' },
            h('div', { className: 'cb-conn-env-cell' },
              h('span', { className: 'cb-metric-label' }, t('cliExecutable')),
              h('code', { className: 'cb-mono', title: cliExecutableTitle, style: { fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } }, cliExecutablePath)),
            h('div', { className: 'cb-conn-env-cell' },
              h('span', { className: 'cb-metric-label' }, t('cliVersionLabel')),
              h('code', { className: 'cb-mono', style: { fontSize: 12.5, fontWeight: 600 } }, cliCheck?.version || t('sizeUnknown'))),
            h('div', { className: 'cb-conn-env-cell' },
              h('span', { className: 'cb-metric-label' }, t('lastCheckedLabel')),
              h('code', { className: 'cb-mono', style: { fontSize: 12 } }, cliCheck?.checkedAt ? formatTime(cliCheck.checkedAt) : t('sizeUnknown')))),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('button', { type: 'button', disabled: checking || !!action || dirty || !snapshotReady, onClick: checkCli, className: 'cb-btn cb-btn-sm' }, checking ? t('inspectBusy') : t('inspect')),
            h('button', { type: 'button', disabled: netProbeBusy || !!action || !snapshotReady, onClick: probeNetwork, className: 'cb-btn cb-btn-sm' }, t(netProbeBusy ? 'probeNetworkBusy' : 'probeNetworkBtn'))),
          setupHasError ? h('div', { role: 'alert', 'data-setup-diagnostics': '1', style: { display: 'grid', gap: 4, padding: '10px 13px', borderRadius: 8, fontSize: 12.5, border: '1px solid var(--cb-danger-border)', background: 'var(--cb-danger-soft)', color: T_TEXT } },
            setupInfo?.message ? h('strong', null, setupInfo.message) : null,
            installDiag && (installDiag.npmErrorCode || installDiag.scriptErrorCode)
              ? h('span', { style: { fontSize: 12, color: T_MUTED } }, translate(t, 'setupDiagnostics', { npm: installDiag.npmErrorCode || '-', script: installDiag.scriptErrorCode || '-' }))
              : null,
            setupInfo?.code && guidance(setupInfo.code)
              ? h('span', { style: { fontSize: 12, color: T_MUTED } }, guidance(setupInfo.code))
              : null) : null,
          netProbe ? h('div', { role: 'status', style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '9px 13px', borderRadius: 8, fontSize: 12.5, border: `1px solid ${netProbe.ok ? 'var(--cb-ok-border)' : 'var(--cb-danger-border)'}`, background: netProbe.ok ? 'var(--cb-ok-soft)' : 'var(--cb-danger-soft)', color: T_TEXT } },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
              h('span', { style: { color: netProbe.ok ? T_OK : T_DANGER, display: 'inline-flex' } }, h(Icon, { kind: netProbe.ok ? 'check' : 'alert', size: 14 })),
              h('strong', null, netProbe.ok
                ? translate(t, 'probeReachable', { ms: netProbe.elapsedMs ?? 0, status: netProbe.status || '-' })
                : translate(t, netProbe.code === 'PROBE_TIMEOUT' ? 'probeTimeout' : 'probeUnreachable', { ms: netProbe.elapsedMs ?? 0 })),
              !netProbe.ok && netProbe.message ? h('span', { style: { color: T_MUTED } }, netProbe.message) : null),
            netProbe.target ? h('code', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } }, netProbe.target.replace(/^https?:\/\//u, '') + (netProbe.viaProxy ? ' ' + translate(t, 'viaProxy', { proxy: netProbe.viaProxy }) : '')) : null) : null,
          h('div', { className: 'cb-conn-meta-row' },
            h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' } },
              translate(t, 'networkFacts', { proxy: status?.proxyUrl || status?.network?.proxy || t('notConfigured'), ca: status?.network?.caFile ? redactUserPath(status.network.caFile) : t('notConfigured'), node: status?.network?.nodeMajor ?? '?' }),
              h(Hint, { label: t('hintShow') }, t('networkHint'))),
            h(SafeExternalLink, { href: guideUrl }, `${t('installationGuide')} ↗`)),
          status?.inheritedCliAuthEnv === true ? h(Notice, null, t('inheritedCliAuthEnvWarning')) : null,
          // 国际版在非 Windows 单账号模式或已生成默认/选中账号登录命令时同样展示登录命令折叠块
          (region !== 'intl' || status?.accounts?.supported === false || Boolean(status?.loginCommand)) ? h('details', { className: 'cb-details-card', open: catalog?.errorCode === 'CLI_LOGIN_REQUIRED' || lastCall?.errorCode === 'CLI_AUTH_REQUIRED' || undefined },
            h('summary', { className: 'cb-details-summary' },
              t('loginTitle'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
            h('div', { className: 'cb-details-body' },
              h(Notice, null, status?.loginCommand
                ? t('loginHelp')
                : (status?.accounts?.selectedId && cliCheck?.state === 'available' ? t('loginAccountMissing') : t('loginMissing'))),
              status?.loginCommand ? h(React.Fragment, null,
                h('code', { className: 'cb-input cb-mono', style: { display: 'block', padding: '8px 10px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 12 } }, status.loginCommand),
                h('button', { type: 'button', onClick: copyLogin, className: 'cb-btn cb-btn-sm', style: { justifySelf: 'start' } }, t('copyLogin'))) : null)) : null),
        h(SettingsSection, { id: `cb-rewrite-${region}`, active: active ? 'connection' : '', group: 'connection', 'aria-label': t('rewriteTitle') },
          h(SectionHeading, { kind: 'connection', actions: h(Chip, { tone: 'brand' }, t('autoSavedChip')) }, t('rewriteTitle')),
          h('div', { className: 'cb-stack-rows', style: { display: 'grid' } },
            h('div', { className: 'cb-group-label' }, t('switchGroupRequest')),
            h(SwitchRow, { title: t('rewriteClientNames'), subtitle: t('rewriteClientNamesToggle'), hint: h(Hint, { label: t('hintShow') }, t('rewriteClientNamesNote')), checked: draft.rewriteClientNames !== false, disabled: busy || rewriteBusy || !!action || dirty || readOnly, onChange: saveRewrite }),
            rewriteBusy ? h(Notice, null, t('saving')) : null,
            lastCall?.diagnostics?.rewrite
              ? h('div', { style: { fontSize: 11.5, color: T_MUTED, lineHeight: 1.45, marginBottom: 6 } }, translate(t, 'rewriteAudit', { hits: lastCall.diagnostics.rewrite.hits ?? 0, residual: lastCall.diagnostics.rewrite.residual ?? 0 }))
              : null,
            h(SwitchRow, { title: t('imageBase64'), subtitle: t('imageBase64Toggle'), hint: h(Hint, { label: t('hintShow') }, t('imageBase64Note')), checked: draft.imageBase64 !== false, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('imageBase64', next) }),
            prefBusyKey === 'imageBase64' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('textStreamTitle'), subtitle: t('textStreamToggle'), checked: draft.textStreamMode === true, disabled: busy || prefBusy || !!action || dirty || readOnly, switchLabel: t('textStreamLabel'), onChange: (next) => savePref('textStreamMode', next) }),
            prefBusyKey === 'textStreamMode' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('historyTrimTitle'), subtitle: t('historyTrimToggle'), hint: h(Hint, { label: t('hintShow') }, t('historyTrimNote')), checked: draft.historyTrimEnabled !== false, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('historyTrimEnabled', next) }),
            prefBusyKey === 'historyTrimEnabled' ? h(Notice, null, t('saving')) : null,
            h('div', { className: 'cb-group-label' }, t('switchGroupAutomation')),
            h(SwitchRow, { title: t('accountRotation'), subtitle: t('accountRotationToggle'), hint: h(Hint, { label: t('hintShow') }, t('accountRotationNote')), checked: rotationOn, disabled: !!action || dirty || readOnly || !!status?.accounts?.storageError, onChange: onRotationChange }),
            h(SwitchRow, { title: t('autoCheckin'), subtitle: t('autoCheckinToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoCheckinNote')), checked: draft.autoCheckin === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoCheckin', next) }),
            prefBusyKey === 'autoCheckin' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('autoTokenKeepalive'), subtitle: t('autoTokenKeepaliveToggle'), hint: h(Hint, { label: t('hintShow') }, t('autoTokenKeepaliveNote')), checked: draft.autoTokenKeepalive === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('autoTokenKeepalive', next) }),
            prefBusyKey === 'autoTokenKeepalive' ? h(Notice, null, t('saving')) : null,
            h(SwitchRow, { title: t('allowCliCredentialRefresh'), subtitle: t('allowCliCredentialRefreshToggle'), hint: h(Hint, { label: t('hintShow') }, t('allowCliCredentialRefreshNote')), checked: draft.allowCliCredentialRefresh === true, disabled: busy || prefBusy || !!action || dirty || readOnly, onChange: (next) => savePref('allowCliCredentialRefresh', next) }),
            prefBusyKey === 'allowCliCredentialRefresh' ? h(Notice, null, t('saving')) : null,
            h('div', { className: 'cb-group-label' }, t('switchGroupDiagnostics')),
            h(SwitchRow, { title: t('captureRequestSamples'), subtitle: t('captureRequestSamplesToggle'), hint: h(Hint, { label: t('hintShow') }, t('captureRequestSamplesNote')), checked: draft.captureRequestSamples === true, disabled: busy || captureBusy || !!action || dirty || readOnly, onChange: saveCapture }),
            captureBusy ? h(Notice, null, t('saving')) : null)),
        h(SettingsDetails, { active: active ? 'connection' : '', group: 'connection', 'data-cli-advanced': '1', className: 'cb-details-card', 'aria-label': t('settings') },
          h('summary', { className: 'cb-details-summary' },
            h('span', { className: 'cb-card-hd-icon' }, h(Icon, { kind: 'connection', size: 14 })),
            t('settings'),
            h(Hint, { label: t('hintShow') }, [t('modelNote'), t('timeoutHelp')].join(' ')),
            h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body' },
            h('div', { className: 'cb-form-grid', style: { paddingTop: 10 } },
              textInput('cliPath', 'text', { 'data-cli-path': '1' }),
              textInput('configDir'),
              formField('model', h('select', {
                className: 'cb-select',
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
                }
              },
                h('option', { value: '' }, catalog?.currentModelId ? `${t('followDefault')} (${catalog.currentModelId})` : t('followDefault')),
                ...models.filter((item) => !hiddenModels.has(item.id)).map((item) => h('option', { key: item.id, value: item.id }, `${item.name} (${item.id})${typeof item.multiplier === 'number' ? ` · ×${item.multiplier}` : ''}`)),
                draft.model && !models.some((item) => !hiddenModels.has(item.id) && item.id === draft.model) ? h('option', { value: draft.model }, draft.model) : null)),
              formField('effort', h('select', { className: 'cb-select', value: draft.effort ?? '', disabled: busy || !!action || readOnly, onChange: (event) => edit('effort', event.target.value) },
                h('option', { value: '' }, t('followDefault')),
                ...efforts.map((item) => h('option', { key: item.id, value: item.id }, item.name || item.id)),
                draft.effort && !efforts.some((item) => item.id === draft.effort) ? h('option', { value: draft.effort }, draft.effort) : null)),
              textInput('timeoutMs', 'number', { min: 15000, max: 600000, step: 1000 }),
              formField('firstByteTimeoutField', h('input', {
                type: 'number', className: 'cb-input', min: 0, max: 600000, step: 1000,
                value: draft.firstByteTimeoutMs ?? 0,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('firstByteTimeoutMs', event.target.value)
              }), t('firstByteTimeoutHint')),
              formField('maxConcurrency', h('input', {
                type: 'number', className: 'cb-input', min: 0, max: 32, step: 1,
                value: draft.maxConcurrency ?? 0,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('maxConcurrency', event.target.value)
              }), t('maxConcurrencyHint')),
              formField('proxyUrlField', h('input', {
                type: 'text', className: 'cb-input',
                value: draft.proxyUrl ?? '',
                placeholder: 'http://127.0.0.1:7897',
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('proxyUrl', event.target.value)
              }), t('proxyUrlHint')),
              formField('maxContextWindowField', h('input', {
                type: 'number', className: 'cb-input', min: 0, max: 2000000, step: 1000,
                value: draft.maxContextWindow ?? 200000,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('maxContextWindow', event.target.value)
              }), t('maxContextWindowHint')),
              formField('keepRecentTrimField', h('input', {
                type: 'number', className: 'cb-input', min: 4, max: 200, step: 1,
                value: draft.keepRecentTrim ?? 12,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('keepRecentTrim', event.target.value)
              }), t('keepRecentTrimHint')),
              formField('maxToolResultCharsField', h('input', {
                type: 'number', className: 'cb-input', min: 200, max: 50000, step: 100,
                value: draft.maxToolResultChars ?? 2000,
                disabled: busy || !!action || readOnly,
                onChange: (event) => edit('maxToolResultChars', event.target.value)
              }), t('maxToolResultCharsHint'))),
            h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, paddingTop: 6 } },
              h('button', { type: 'button', disabled: busy || !!action || !dirty || readOnly, onClick: save, className: 'cb-btn cb-btn-primary' }, busy ? t('saving') : t('save'))))))
    })
