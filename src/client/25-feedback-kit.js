    // @locales-blocks:feedback
    // Self-contained browser helpers: no filesystem scan, model request or external upload.
    function createFeedbackKit() {
      const encoder = new TextEncoder()
      const MAX_ARCHIVE = 32 * 1024 * 1024
      const textKeys = ['title', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'missingReason', 'steps', 'expected', 'actual', 'errorText', 'tool', 'context', 'frequency', 'network', 'workaround']
      const limits = { title: 160, context: 16000, steps: 8000, expected: 4000, actual: 8000, errorText: 16000 }
      const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu
      const clean = (v, max = 2000) => typeof v === 'string' ? v.slice(0, max) : ''
      function inspectImage(bytes, type) {
        // Bound decoded dimensions before asking the browser to allocate a bitmap.
        let width, height
        const text = (at, length) => String.fromCharCode(...bytes.subarray(at, at + length))
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        if (type === 'image/png' && bytes.length >= 24 && bytes[0] === 137 && text(1, 7) === 'PNG\r\n\x1a\n' && text(12, 4) === 'IHDR') {
          width = view.getUint32(16); height = view.getUint32(20)
        } else if (type === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216) {
          let at = 2
          while (at + 3 < bytes.length) {
            if (bytes[at++] !== 255) throw Error('jpeg marker')
            while (bytes[at] === 255) at++
            const marker = bytes[at++]
            if (marker === 217 || marker === 218) break
            if (marker === 1 || marker >= 208 && marker <= 215) continue
            if (at + 2 > bytes.length) break
            const length = view.getUint16(at)
            if (length < 2 || at + length > bytes.length) throw Error('jpeg segment')
            if ([192, 193, 194, 195, 197, 198, 199, 201, 202, 203, 205, 206, 207].includes(marker) && length >= 8) {
              height = view.getUint16(at + 3); width = view.getUint16(at + 5); break
            }
            at += length
          }
        } else if (type === 'image/webp' && bytes.length >= 30 && text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
          const chunk = text(12, 4)
          if (chunk === 'VP8X') {
            width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16); height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)
          } else if (chunk === 'VP8L' && bytes[20] === 47) {
            width = 1 + bytes[21] + ((bytes[22] & 63) << 8); height = 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 15) << 10)
          } else if (chunk === 'VP8 ' && bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
            width = view.getUint16(26, true) & 16383; height = view.getUint16(28, true) & 16383
          }
        }
        if (!(width > 0 && height > 0) || width * height > 16000000 || Math.max(width, height) > 8192) throw Error('image dimensions or format')
        return { width, height }
      }
      // @redact-block
      function redact(text) {
        if (typeof text !== 'string' || !text) return ''
        let out = redactPemPrivateKeys(text, { allowUnclosed: true, unclosedPlaceholder: '[REDACTED_TRUNCATED_PRIVATE_KEY]' })
        out = redactCommonSecrets(out, { mode: 'sample' })
        // 复用 10-helpers.js 的 redactUserPath() 单一实现，脱敏本机用户目录中的操作系统用户名
        return redactUserPath(out)
      }
      const redactObject = value => typeof value === 'string' ? redact(value) : Array.isArray(value) ? value.map(redactObject) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactObject(item)])) : value
      const strings = (obj, keys, max = 128) => Object.fromEntries(keys.filter(k => typeof obj?.[k] === 'string').map(k => [k, clean(obj[k], max)]))
      function facts(obj) {
        if (!obj || typeof obj !== 'object') return {}
        // Only numbers, booleans and named diagnostic labels; never copy arbitrary nested strings.
        const labels = new Set(['channel', 'exitSignal', 'requestLimitStage', 'streamReason', 'streamPhase', 'parseStage', 'lastFrameClass', 'terminationInitiator', 'structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource', 'outputMode', 'inputType', 'valueType', 'textType', 'toolCallsType', 'reason'])
        const result = {}
        const numbers = new Set(('messageCount toolCount trimmedToolMessages trimmedChars promptBytes systemBytes messagesBytes toolsBytes schemaBytes envelopeOverheadBytes cliInputBytes requestLimitBytes requestActualBytes requestBytes streamInputBytes timeoutMs totalFrames imageCount offloadedImageCount imageBytes imageBase64Bytes inlineImageDataUriCount inlineImageDataUriChars stdoutBytes stderrBytes durationMs frameIndex frameCount frameBytes initCount resultCount exitCode characters bytes completeContainers validProtocolCandidates ignoredContainers duplicateProtocolCandidates openContainerDepth finalResultCount elapsedMs firstByteMs firstFrameMs lastFrameMs').split(' '))
        const flags = new Set(('firstFinalSeen closeObserved deadlineReached tailFrame resultTypePresent hasText hasToolCalls hasStructuredOutput resultTypeValid containerSummariesTruncated scanIncomplete scanBroken insideString incompleteTailIgnored').split(' '))
        for (const [key, value] of Object.entries(obj)) {
          if (numbers.has(key) && Number.isSafeInteger(value) && value >= 0) result[key] = value
          if (key === 'exitCode' && Number.isSafeInteger(value) && value >= -2147483648 && value <= 4294967295) result[key] = value
          if (flags.has(key) && typeof value === 'boolean') result[key] = value
          if (labels.has(key) && typeof value === 'string') result[key] = clean(value, 128).replace(/[^a-zA-Z0-9_.:/ -]/gu, '_')
        }
        if (Array.isArray(obj.normalizations)) result.normalizations = obj.normalizations.slice(0, 16).filter(x => typeof x === 'string').map(x => clean(x, 128).replace(/[^a-zA-Z0-9_.:/ -]/gu, '_'))
        if (Array.isArray(obj.containerSummaries)) result.containerSummaries = obj.containerSummaries.slice(0, 12).map(facts)
        return result
      }
      function logs(report, detailed) {
        const entries = (Array.isArray(report?.entries) ? report.entries : []).slice(-100).map(entry => {
          const result = { ...strings(entry, ['state', 'model', 'effort', 'errorCode', 'cliVersion', 'pluginVersion', 'controlClass']), diagnostics: facts(entry.diagnostics), processDiagnostics: facts(entry.processDiagnostics), responseDiagnostics: facts(entry.responseDiagnostics) }
          if (uuid.test(entry.id)) result.id = entry.id
          if (uuid.test(entry.accountId)) result.accountId = entry.accountId
          for (const key of ['at', 'durationMs', 'timeoutMs', 'inputTokens', 'outputTokens', 'uncachedInputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'toolCalls', 'offloadImages', 'offloadImagesRequested', 'historyOffloadedImages']) if (Number.isSafeInteger(entry[key]) && entry[key] >= 0) result[key] = entry[key]
          for (const key of ['imageRequest', 'captureAttempted', 'sampleAvailable', 'cancelled']) if (typeof entry[key] === 'boolean') result[key] = entry[key]
          if (detailed && entry.imageRequest !== true && entry.state === 'error' && typeof entry.sample?.head === 'string') result.sample = { ...strings(entry.sample, ['head', 'tail'], 262144), truncated: entry.sample.truncated === true, originalBytes: Number.isSafeInteger(entry.sample.originalBytes) ? entry.sample.originalBytes : null }
          return result
        })
        return { schemaVersion: 1, ...strings(report, ['pluginVersion', 'storageError']), exportedAt: Number.isSafeInteger(report?.exportedAt) ? report.exportedAt : null, environment: strings(report?.environment, ['platform', 'arch', 'nodeVersion']), entries }
      }
      function validate(form, pictures) {
        for (const [key, minimum] of Object.entries({ title: 6, actual: 5 })) if ((form[key] || '').trim().length < minimum) return key
        if (!pictures.length || pictures.length > 6) return 'screenshots'
        if (pictures.some(x => !(x.bytes instanceof Uint8Array) || x.bytes.length > 5 * 1024 * 1024) || pictures.reduce((sum, x) => sum + x.bytes.length, 0) > 20 * 1024 * 1024) return 'screenshots'
        return null
      }
      function importLogs(text, region) {
        if (encoder.encode(text).length > 4 * 1024 * 1024) throw Error('log-size')
        const data = JSON.parse(text)
        if (data?.schemaVersion !== 1 || !Array.isArray(data.entries) || data.entries.length > 100 || data.entries.some(x => !x || Array.isArray(x) || typeof x !== 'object' || !uuid.test(x.id))) throw Error('log-shape')
        if (new Set(data.entries.map(x => x.id.toLowerCase())).size !== data.entries.length) throw Error('log-duplicate-id')
        if (data.region !== undefined && data.region !== region || data.provider !== undefined && data.provider !== 'codebuddy-cli-' + region) throw Error('log-region')
        return { report: logs(data, true), regionVerified: data.region === region || data.provider === 'codebuddy-cli-' + region }
      }
      function safeStatus(status, config) {
        return { ...strings(status, ['provider', 'pluginVersion', 'responseMode', 'model', 'effort']),
          timeoutMs: Number.isSafeInteger(status?.timeoutMs) ? status.timeoutMs : null,
          activeCalls: Number.isSafeInteger(status?.activeCalls) ? status.activeCalls : null,
          cliCheck: { ...strings(status?.cliCheck, ['state', 'version', 'code']), checkedAt: Number.isSafeInteger(status?.cliCheck?.checkedAt) ? status.cliCheck.checkedAt : null },
          configuration: { ...strings(config, ['model', 'effort']), explicitCliPath: !!config?.cliPath, explicitConfigDirectory: !!config?.configDir, timeoutMs: Number.isSafeInteger(config?.timeoutMs) ? config.timeoutMs : null },
          accounts: { independentAccountSelected: !!status?.accounts?.selectedId, count: Array.isArray(status?.accounts?.accounts) ? status.accounts.accounts.length : null, supported: status?.accounts?.supported === true },
          catalog: { ...strings(status?.catalog, ['state']), modelCount: Array.isArray(status?.catalog?.models) ? status.catalog.models.length : null } }
      }
      const CRC32_TABLE = (() => {
        const table = new Uint32Array(256)
        for (let i = 0; i < 256; i += 1) {
          let c = i
          for (let j = 0; j < 8; j += 1) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
          table[i] = c >>> 0
        }
        return table
      })()
      async function archive(files) {
        const chunks = [], central = []
        let offset = 0, centralBytes = 0
        const crc = (bytes) => {
          let n = 0xffffffff
          for (let i = 0; i < bytes.length; i += 1) n = (n >>> 8) ^ CRC32_TABLE[(n ^ bytes[i]) & 0xff]
          return (n ^ 0xffffffff) >>> 0
        }
        for (const file of files) {
          if (!/^[a-zA-Z0-9_./-]+$/u.test(file.name) || file.name.includes('..') || file.name.startsWith('/')) throw Error('unsafe archive path')
          const name = encoder.encode(file.name), bytes = typeof file.data === 'string' ? encoder.encode(file.data) : file.data
          const checksum = crc(bytes), local = new Uint8Array(30 + name.length), a = new DataView(local.buffer)
          a.setUint32(0, 0x04034b50, true); a.setUint16(4, 20, true); a.setUint16(6, 0x800, true); a.setUint16(12, 33, true)
          a.setUint32(14, checksum, true); a.setUint32(18, bytes.length, true); a.setUint32(22, bytes.length, true); a.setUint16(26, name.length, true); local.set(name, 30)
          const dir = new Uint8Array(46 + name.length), b = new DataView(dir.buffer)
          b.setUint32(0, 0x02014b50, true); b.setUint16(4, 20, true); b.setUint16(6, 20, true); b.setUint16(8, 0x800, true); b.setUint16(14, 33, true)
          b.setUint32(16, checksum, true); b.setUint32(20, bytes.length, true); b.setUint32(24, bytes.length, true); b.setUint16(28, name.length, true); b.setUint32(42, offset, true); dir.set(name, 46)
          chunks.push(local, bytes); central.push(dir); offset += local.length + bytes.length; centralBytes += dir.length
          if (offset + centralBytes > MAX_ARCHIVE) throw Error('archive too large')
        }
        const end = new Uint8Array(22), d = new DataView(end.buffer)
        d.setUint32(0, 0x06054b50, true); d.setUint16(8, files.length, true); d.setUint16(10, files.length, true); d.setUint32(12, centralBytes, true); d.setUint32(16, offset, true)
        return new Blob([...chunks, ...central, end], { type: 'application/zip' })
      }
      // 非安全上下文（如局域网 HTTP）下 crypto.randomUUID / crypto.subtle 不可用时的纯 JS 降级实现
      function safeRandomId() {
        if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID()
        if (typeof globalThis.crypto?.getRandomValues === 'function') {
          const b = new Uint8Array(16)
          globalThis.crypto.getRandomValues(b)
          b[6] = (b[6] & 0x0f) | 0x40
          b[8] = (b[8] & 0x3f) | 0x80
          const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
          return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
        }
        return `fb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      }
      function sha256HexFallback(bytes) {
        const K = [
          0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
          0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
          0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
          0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
          0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
          0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
          0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
          0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
        ]
        const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
        const len = bytes.length
        const bitLenHi = Math.floor((len * 8) / 0x100000000)
        const bitLenLo = (len * 8) >>> 0
        const paddedLen = Math.ceil((len + 9) / 64) * 64
        const buf = new Uint8Array(paddedLen)
        buf.set(bytes)
        buf[len] = 0x80
        const view = new DataView(buf.buffer)
        view.setUint32(paddedLen - 8, bitLenHi, false)
        view.setUint32(paddedLen - 4, bitLenLo, false)
        const w = new Uint32Array(64)
        const rotr = (x, n) => (x >>> n) | (x << (32 - n))
        for (let off = 0; off < paddedLen; off += 64) {
          for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false)
          for (let i = 16; i < 64; i += 1) {
            const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
            const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
            w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
          }
          let [a, b, c, d, e, f, g, hh] = H
          for (let i = 0; i < 64; i += 1) {
            const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
            const ch = (e & f) ^ ((~e) & g)
            const t1 = (hh + S1 + ch + K[i] + w[i]) >>> 0
            const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
            const maj = (a & b) ^ (a & c) ^ (b & c)
            const t2 = (S0 + maj) >>> 0
            hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0
          }
          H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0
          H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + hh) >>> 0
        }
        return H.map((x) => x.toString(16).padStart(8, '0')).join('')
      }
      async function sha256Hex(bytes) {
        if (typeof globalThis.crypto?.subtle?.digest === 'function') {
          const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes)
          return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('')
        }
        return sha256HexFallback(bytes)
      }
      async function prepare({ form, pictures, report, region, status, config, browser, detailed = false, attachments = [], logSource = 'automatic', localRegionConfirmed = false, logRegionEvidence = 'none' }) {
        const invalid = validate(form, pictures)
        if (invalid) throw Error(invalid)
        if (!['cn', 'intl'].includes(region)) throw Error('region')
        const user = Object.fromEntries(textKeys.map(key => [key, clean(form[key], limits[key] || 2000).trim()]))
        const diagnostics = logs(report, false)
        const target = user.diagnosticId ? diagnostics.entries.find(x => x.id?.toLowerCase() === user.diagnosticId.toLowerCase()) : null
        if (detailed && target) {
          const captured = logs(report, true).entries.find(x => x.id?.toLowerCase() === user.diagnosticId.toLowerCase())
          if (captured?.sample) target.sample = captured.sample
        }
        const gapPair = (key, extra = '') => extra ? `${feedbackZh[key]} / ${feedbackEn[key]} ${extra}` : `${feedbackZh[key]} ${feedbackEn[key]}`
        const gaps = [gapPair('feedbackGapBounded')]
        if (status?.pluginVersion && status.pluginVersion !== PLUGIN_VERSION) gaps.push(gapPair('feedbackGapVersionMismatch'))
        if (!status) gaps.push(gapPair('feedbackGapStatusUnavailable'))
        if (!target) gaps.push(gapPair('feedbackGapNoMatch'))
        for (const key of ['steps', 'errorText', 'occurredAt', 'dshVersion', 'model']) if (!user[key]) gaps.push(gapPair('feedbackGapRecommended', key))
        if (!user.sessionId) gaps.push(gapPair('feedbackGapNoSession'))
        if (!report) gaps.push(gapPair('feedbackGapNoReport'))
        if (diagnostics.storageError) gaps.push(gapPair('feedbackGapStorage', diagnostics.storageError))
        if (!detailed || !diagnostics.entries.some(x => x.sample)) gaps.push(gapPair('feedbackGapNoSample'))
        if (!attachments.length) gaps.push(gapPair('feedbackGapNoSupplements'))
        if (status?.activeCalls > 0) gaps.push(gapPair('feedbackGapActiveCalls'))
        if (target?.pluginVersion && status?.pluginVersion && target.pluginVersion !== status.pluginVersion) gaps.push(gapPair('feedbackGapEventVersion'))
        const id = safeRandomId(), at = new Date().toISOString()
        const document = { schemaVersion: 1, reportId: id, exportedAt: at, region,
          userProvided: user, automatic: { uiVersion: PLUGIN_VERSION, logSource: { kind: logSource === 'local-file' ? 'local-file' : 'automatic', localRegionConfirmed: logSource === 'local-file' && localRegionConfirmed, regionEvidence: ['file-metadata', 'user-confirmed'].includes(logRegionEvidence) ? logRegionEvidence : 'none' }, diagnosticCoverage: { retainedCalls: diagnostics.entries.length, earliestAt: diagnostics.entries.length ? Math.min(...diagnostics.entries.map(x => x.at).filter(Number.isFinite)) : null, latestAt: diagnostics.entries.length ? Math.max(...diagnostics.entries.map(x => x.at).filter(Number.isFinite)) : null }, browser: strings(browser, ['userAgent', 'language', 'timezone', 'utcOffset']), status: safeStatus(status, config), diagnosticMatch: target ? 'exact-id' : 'not-found', selectedEvent: target || null },
          evidenceGaps: gaps, privacy: { rawRepliesRequested: detailed, includesRawReplies: diagnostics.entries.some(x => x.sample), screenshotMetadataRemoved: true, automaticSecretRedaction: 'best-effort text patterns only; pixels require manual review', includesCredentialsByDesign: false, userReviewRequired: true } }
        const files = [{ name: 'report.json', data: JSON.stringify(redactObject(document), null, 2) }, { name: 'diagnostics.json', data: JSON.stringify(redactObject(diagnostics), null, 2) }]
        if (attachments.length > 3 || attachments.reduce((sum, x) => sum + encoder.encode(x.text).length, 0) > 4 * 1024 * 1024) throw Error('attachments')
        attachments.forEach((item, i) => files.push({ name: `supplements/context-${i + 1}.txt`, data: redact(item.text) }))
        pictures.forEach((item, i) => files.push({ name: `screenshots/context-${i + 1}.png`, data: item.bytes }))
        const notProvided = `${feedbackZh.feedbackNotProvided} / ${feedbackEn.feedbackNotProvided}`
        const sectionHeading = (key) => `${feedbackZh['feedbackHeading' + key]} / ${feedbackEn['feedbackHeading' + key]}`
        files.push({ name: 'README.md', data: redact(`# ${feedbackZh.feedbackReportTitle} / ${feedbackEn.feedbackReportTitle}\n\n${feedbackZh.feedbackReportMeta} ${id} · ${at} · ${region}\n\n\n${feedbackZh.feedbackReportNoUpload} / ${feedbackEn.feedbackReportNoUpload}\n\n` + textKeys.map(key => `## ${sectionHeading(key)}\n\n${user[key] || notProvided}\n`).join('\n') + `\n## ${feedbackZh.feedbackReportLimitsTitle} / ${feedbackEn.feedbackReportLimitsTitle}\n\n` + gaps.map(x => '- ' + x).join('\n') + `\n\n${feedbackZh.feedbackReportDisclaimer} ${feedbackEn.feedbackReportDisclaimer}\n`) })
        const manifest = { schemaVersion: 1, reportId: id, exportedAt: at, region, files: [] }
        for (const file of files) {
          const bytes = typeof file.data === 'string' ? encoder.encode(file.data) : file.data
          const sha256 = await sha256Hex(bytes)
          manifest.files.push({ path: file.name, bytes: bytes.length, sha256 })
        }
        files.push({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) })
        return { name: `dsh-codebuddy-feedback-${region}-${at.slice(0, 10)}-${id}.zip`, files, manifest, gaps, document }
      }
      return { validate, prepare, archive, redact, logs, safeStatus, inspectImage, importLogs }
    }
