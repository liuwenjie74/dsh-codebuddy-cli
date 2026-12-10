    const PANEL_ID = 'codebuddy-cli'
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
      function redactPemBlocks(text) {
        if (!text.includes('PRIVATE KEY')) return text
        const beginRe = /^-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
        const endRe = /^-----END [A-Z0-9 ]{0,40}PRIVATE KEY-----/u
        const parts = []
        let cursor = 0
        let replaced = false
        while (cursor < text.length) {
          const beginIdx = text.indexOf('-----BEGIN ', cursor)
          if (beginIdx === -1) { parts.push(text.slice(cursor)); break }
          const mBegin = beginRe.exec(text.slice(beginIdx, beginIdx + 72))
          if (!mBegin) { parts.push(text.slice(cursor, beginIdx + 11)); cursor = beginIdx + 11; continue }
          let searchFrom = beginIdx + mBegin[0].length
          let matchedEndAfter = -1
          while (searchFrom < text.length) {
            const endIdx = text.indexOf('-----END ', searchFrom)
            if (endIdx === -1) break
            const mEnd = endRe.exec(text.slice(endIdx, endIdx + 70))
            if (mEnd) { matchedEndAfter = endIdx + mEnd[0].length; break }
            searchFrom = endIdx + 9
          }
          if (matchedEndAfter === -1) {
            parts.push(text.slice(cursor, beginIdx), '[REDACTED_TRUNCATED_PRIVATE_KEY]')
            replaced = true
            break
          }
          parts.push(text.slice(cursor, beginIdx), '[REDACTED_PRIVATE_KEY]')
          cursor = matchedEndAfter
          replaced = true
        }
        return replaced ? parts.join('') : text
      }
      function redact(text) {
        if (typeof text !== 'string' || !text) return ''
        let out = redactPemBlocks(text)
          // 优先脱敏凭据类头部（允许冒号等前缀分隔符）与转义引号键值
          .replace(/\b(Bearer\s+)[^\s"'`,;{}()\[\]]+/giu, '$1[REDACTED]')
          .replace(/\b(Basic\s+)[A-Za-z0-9+/]{8,}={0,2}\b/giu, '$1[REDACTED]')
          .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu, '[REDACTED_JWT]')
          .replace(/((?:https?|socks5h?|socks4a?|ftp|wss?):\/\/)([^/\s:@]{1,128}):([^/\s@]{1,256})@/giu, '$1[REDACTED]:[REDACTED]@')
          .replace(/([?&](?:token|access_token|refresh_token|api_key|apikey|key|secret|password|passwd|auth|signature|sig)=)([^&#\s]+)/giu, '$1[REDACTED]')
          .replace(/((?:\\?["']?(?:api[_-]?key|access[_-]?token|refresh[_-]?token|authorization|cookie|password|secret|token)\\?["']?)\s*[:=]\s*)(?:\\"(?:[^"\\\r\n]|\\(?!").)*\\"|"(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|[^\s,;}]+)/giu, '$1[REDACTED]')
          .replace(/\b(?:gh[pousr]_[a-zA-Z0-9_]{16,}|github_pat_[a-zA-Z0-9_]{16,}|sk-[a-zA-Z0-9_-]{16,})\b/gu, '[REDACTED]')
        // 脱敏本机用户目录中的操作系统用户名（兼容 JSON 双反斜杠转义路径）
        out = out
          .replace(/([A-Za-z]:\\{1,2}Users\\{1,2})([^\\/\s"'<>|]+)/giu, '$1<user>')
          .replace(/(\/(?:Users|home)\/)([^/\s"'<>|]+)/gu, '$1<user>')
        return out
      }
      const redactObject = value => typeof value === 'string' ? redact(value) : Array.isArray(value) ? value.map(redactObject) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactObject(item)])) : value
      const strings = (obj, keys, max = 128) => Object.fromEntries(keys.filter(k => typeof obj?.[k] === 'string').map(k => [k, clean(obj[k], max)]))
      function facts(obj) {
        if (!obj || typeof obj !== 'object') return {}
        // Only numbers, booleans and named diagnostic labels; never copy arbitrary nested strings.
        const labels = new Set(['channel', 'exitSignal', 'requestLimitStage', 'streamReason', 'streamPhase', 'parseStage', 'lastFrameClass', 'terminationInitiator', 'structuredOutputType', 'finalSubtypeClass', 'noticeClass', 'noticeSource', 'outputMode', 'inputType', 'valueType', 'textType', 'toolCallsType', 'reason'])
        const result = {}
        const numbers = new Set(('messageCount toolCount promptBytes systemBytes messagesBytes toolsBytes schemaBytes envelopeOverheadBytes cliInputBytes requestLimitBytes requestActualBytes requestBytes streamInputBytes timeoutMs totalFrames imageCount offloadedImageCount imageBytes imageBase64Bytes inlineImageDataUriCount inlineImageDataUriChars stdoutBytes stderrBytes durationMs frameIndex frameCount frameBytes initCount resultCount exitCode characters bytes completeContainers validProtocolCandidates ignoredContainers duplicateProtocolCandidates openContainerDepth finalResultCount elapsedMs firstByteMs firstFrameMs lastFrameMs').split(' '))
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
      async function archive(files) {
        const chunks = [], central = []
        let offset = 0, centralBytes = 0
        const crc = bytes => { let n = 0xffffffff; for (const b of bytes) { n ^= b; for (let j = 0; j < 8; j++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0) } return (n ^ 0xffffffff) >>> 0 }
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

    // 按需懒初始化反馈打包工具：首屏正常态不分配 CRC32 查找表与打包闭包，仅在用户展开反馈或降级态时实例化
    let cachedFeedbackKit = null
    const getFeedbackKit = () => (cachedFeedbackKit ??= createFeedbackKit())
    function IssueFeedback({ t, region, statusUrl, diagnosticsUrl, config, dirty, active = true, logTools, embedded = false }) {
      const feedbackKit = React.useMemo(() => getFeedbackKit(), [])
      const [form, setForm] = React.useState({})
      const [pictures, setPictures] = React.useState([])
      const [attachments, setAttachments] = React.useState([])
      const [detailed, setDetailed] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [message, setMessage] = React.useState('')
      const [available, setAvailable] = React.useState(null)
      const [logLoading, setLogLoading] = React.useState(false)
      const [localReport, setLocalReport] = React.useState(null)
      const [localCandidate, setLocalCandidate] = React.useState(null)
      const [localConfirmed, setLocalConfirmed] = React.useState(false)
      const [eventSearch, setEventSearch] = React.useState('')
      const [showAllEvents, setShowAllEvents] = React.useState(false)
      const logSequence = React.useRef(0)
      const [prepared, setPrepared] = React.useState(null)
      const [consent, setConsent] = React.useState(false)
      const lock = React.useRef(false)
      const mounted = React.useRef(true)
      const urls = React.useRef(new Set())
      const controllers = React.useRef(new Set())
      const feedbackTimers = React.useRef(new Set())
      React.useEffect(() => {
        mounted.current = true
        return () => {
          mounted.current = false
          for (const ctrl of controllers.current) { try { ctrl.abort() } catch {} }
          controllers.current.clear()
          for (const id of feedbackTimers.current) clearTimeout(id)
          feedbackTimers.current.clear()
          for (const url of urls.current) URL.revokeObjectURL(url)
          urls.current.clear()
        }
      }, [])
      const invalidate = () => { setPrepared(null); setConsent(false); setMessage('') }
      const edit = (key, value) => { invalidate(); setForm(old => ({ ...old, [key]: value })) }
      const getJson = async (url, detail = false, externalController = null) => {
        const controller = externalController || new AbortController()
        controllers.current.add(controller)
        const timeout = setTimeout(() => controller.abort(), 15000)
        try {
          const response = await fetch(url, { signal: controller.signal, cache: 'no-store', ...(detail ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DSH-CodeBuddy-Action': '1' }, body: JSON.stringify({ action: 'exportDetailedLogs' }) } : {}) })
          if (!response.ok) throw Error('unavailable')
          return await response.json()
        } finally {
          clearTimeout(timeout)
          controllers.current.delete(controller)
        }
      }
      const refresh = async (manual = true, externalController = null) => {
        const sequence = ++logSequence.current
        setLogLoading(true)
        if (manual) invalidate()
        try {
          const result = await getJson(diagnosticsUrl, false, externalController)
          if (!Array.isArray(result?.entries)) throw Error('invalid diagnostic report')
          if (!mounted.current || sequence !== logSequence.current) return
          setAvailable(feedbackKit.logs(result, false)); setMessage(t('feedbackReady'))
        } catch { if (mounted.current && sequence === logSequence.current) { setAvailable(null); setMessage(t('feedbackNoLogs')) } }
        finally { if (mounted.current && sequence === logSequence.current) setLogLoading(false) }
      }
      React.useEffect(() => {
        if (!active) { setLogLoading(false); return }
        const controller = typeof AbortController === 'function' ? new AbortController() : null
        if (!localReport) void refresh(false, controller)
        return () => {
          logSequence.current++
          try { controller?.abort() } catch {}
        }
      }, [active, localReport, diagnosticsUrl])
      const chooseLocalLog = async event => {
        const file = event.target.files?.[0]; event.target.value = ''
        if (!file || lock.current) return
        lock.current = true; setBusy(true); invalidate(); setLocalCandidate(null); setLocalConfirmed(false)
        try {
          if (!/\.json$/iu.test(file.name) || /^(?:auth|credentials?|tokens?|cookies?|secrets?)(?:[._-]|$)/iu.test(file.name) || file.size > 4 * 1024 * 1024) throw Error('log-file')
          const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
          if (!mounted.current) return
          setLocalCandidate(feedbackKit.importLogs(text, region))
        } catch (error) { if (mounted.current) setMessage(t(error.message === 'log-region' ? 'feedbackLocalWrongRegion' : 'feedbackLocalFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const useLocalLog = () => {
        if (!localCandidate || !localCandidate.regionVerified && !localConfirmed) return
        logSequence.current++; setLogLoading(false); invalidate()
        setLocalReport(localCandidate); setAvailable(feedbackKit.logs(localCandidate.report, false)); setLocalCandidate(null)
      }
      const useAutomaticLog = () => {
        invalidate(); setLocalCandidate(null)
        if (localReport) setLocalReport(null)
        else void refresh()
      }
      const choosePictures = async event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        if (!files.length || lock.current) return
        invalidate(); lock.current = true; setBusy(true)
        const added = []
        try {
          if (pictures.length + files.length > 6 || files.reduce((s, f) => s + f.size, 0) > 20 * 1024 * 1024) throw Error('size')
          for (const file of files) {
            if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw Error('image')
            feedbackKit.inspectImage(new Uint8Array(await file.arrayBuffer()), file.type)
            const bitmap = await createImageBitmap(file)
            let png
            try {
              if (bitmap.width * bitmap.height > 16000000 || Math.max(bitmap.width, bitmap.height) > 8192) throw Error('dimensions')
              const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height
              const context = canvas.getContext('2d'); if (!context) throw Error('canvas')
              context.drawImage(bitmap, 0, 0)
              png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
            } finally { bitmap.close() }
            if (!png || png.size > 5 * 1024 * 1024) throw Error('converted size')
            const bytes = new Uint8Array(await png.arrayBuffer()), url = URL.createObjectURL(png)
            urls.current.add(url); added.push({ bytes, url })
          }
          if (!mounted.current) {
            for (const item of added) { URL.revokeObjectURL(item.url); urls.current.delete(item.url) }
            return
          }
          if ([...pictures, ...added].reduce((s, f) => s + f.bytes.length, 0) > 20 * 1024 * 1024) throw Error('total')
          setPictures(old => [...old, ...added])
        } catch { for (const item of added) { URL.revokeObjectURL(item.url); urls.current.delete(item.url) } if (mounted.current) setMessage(t('feedbackImageFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const chooseAttachments = async event => {
        const files = Array.from(event.target.files || []); event.target.value = ''
        if (!files.length || lock.current) return
        invalidate(); lock.current = true; setBusy(true)
        try {
          if (attachments.length + files.length > 3 || files.reduce((s, f) => s + f.size, 0) > 4 * 1024 * 1024) throw Error('size')
          const added = []
          for (const file of files) {
            if (!/\.(txt|md|json|log)$/iu.test(file.name) || /^(?:auth|credentials?|tokens?|cookies?|secrets?)(?:[._-]|$)/iu.test(file.name) || file.size > 4 * 1024 * 1024) throw Error('type')
            const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
            if (text.includes('\0')) throw Error('binary')
            // 为每个补充文本附件生成稳定唯一 id，防止增删条目时 key 索引漂移
            added.push({ id: (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') ? crypto.randomUUID() : `att-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, text })
          }
          if ([...attachments, ...added].reduce((s, x) => s + new TextEncoder().encode(x.text).length, 0) > 4 * 1024 * 1024) throw Error('total')
          if (!mounted.current) return
          setAttachments(old => [...old, ...added])
        } catch { if (mounted.current) setMessage(t('feedbackAttachmentFailed')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const prepare = async () => {
        if (lock.current) return
        const invalid = feedbackKit.validate(form, pictures)
        if (invalid) { setMessage(t('feedbackInvalid') + t(invalid === 'screenshots' ? 'feedbackScreenshots' : 'feedback' + invalid)); return }
        lock.current = true; setBusy(true); invalidate()
        try {
          const [logResult, statusResult] = await Promise.allSettled([localReport ? Promise.resolve(localReport.report) : getJson(diagnosticsUrl, detailed), getJson(statusUrl)])
          if (!mounted.current) return
          const report = logResult.status === 'fulfilled' && Array.isArray(logResult.value?.entries) ? logResult.value : null
          if (report) setAvailable(feedbackKit.logs(report, false))
          const next = await feedbackKit.prepare({ form, pictures, attachments, detailed, report, region, config, logSource: localReport ? 'local-file' : 'automatic', localRegionConfirmed: !!localReport, logRegionEvidence: localReport ? localReport.regionVerified ? 'file-metadata' : 'user-confirmed' : 'none', status: statusResult.status === 'fulfilled' ? statusResult.value : null,
            browser: { userAgent: navigator.userAgent, language: navigator.language, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, utcOffset: String(new Date().getTimezoneOffset()) } })
          if (!mounted.current) return
          setPrepared(next)
          if (!report) setMessage(t('feedbackNoLogs'))
          else if (form.diagnosticId && next.document.automatic.diagnosticMatch !== 'exact-id') setMessage(t('feedbackNoMatch'))
        } catch { if (mounted.current) setMessage(t('feedbackFailure')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const download = async () => {
        if (lock.current || !prepared || !consent) return
        lock.current = true; setBusy(true)
        try {
          const blob = await feedbackKit.archive(prepared.files)
          if (!mounted.current) return
          const url = URL.createObjectURL(blob)
          urls.current.add(url)
          const anchor = document.createElement('a'); anchor.href = url; anchor.download = prepared.name
          document.body.appendChild(anchor); anchor.click(); anchor.remove()
          const tid = setTimeout(() => { feedbackTimers.current.delete(tid); URL.revokeObjectURL(url); urls.current.delete(url) }, 60000)
          feedbackTimers.current.add(tid)
          setMessage(t('feedbackDownloaded'))
        } catch { if (mounted.current) setMessage(t('feedbackFailure')) }
        finally { lock.current = false; if (mounted.current) setBusy(false) }
      }
      const required = new Set(['title', 'actual'])
      const recommended = new Set(['steps', 'expected', 'errorText', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'tool', 'context', 'frequency'])
      // Priority is a small coloured dot, not a literal '#'. The hash used to be
      // rendered as UI text, which read like a stray markdown symbol and put a
      // "# " prefix in front of every field title.
      const mark = tier => h('span', { 'data-feedback-priority': tier, title: t('feedbackTier' + tier), 'aria-hidden': true, style: { flex: '0 0 auto', width: 6, height: 6, borderRadius: 999, background: tier === 'required' ? T_DANGER : tier === 'recommended' ? T_WARN : T_MUTED, marginRight: 7 } })
      const field = (key, multiline = false) => h('label', { key, className: 'cb-form-item' },
        h('span', { className: 'cb-form-label', style: { color: T_TEXT } }, mark(required.has(key) ? 'required' : recommended.has(key) ? 'recommended' : 'optional'), t('feedback' + key)),
        h(multiline ? 'textarea' : 'input', { className: multiline ? 'cb-textarea' : 'cb-input', 'aria-label': t('feedback' + key), value: form[key] || '', disabled: busy, ...(multiline ? { rows: 3 } : { type: key === 'occurredAt' ? 'datetime-local' : 'text' }), required: required.has(key), maxLength: key === 'context' || key === 'errorText' ? 16000 : key === 'steps' || key === 'actual' ? 8000 : key === 'title' ? 160 : key === 'expected' ? 4000 : 2000, onChange: e => edit(key, e.target.value) }))
      const selectedEvent = form.diagnosticId ? available?.entries?.find(x => x.id?.toLowerCase() === form.diagnosticId.toLowerCase()) : null
      const events = (available?.entries || []).slice().reverse().filter(x => x.id)
      const failures = events.filter(x => x.state === 'error' && !x.controlClass && !x.cancelled && !x.offloadImagesRequested)
      const visibleEvents = (showAllEvents || !failures.length ? events : failures).filter(x => `${x.id} ${x.model} ${x.errorCode} ${x.at ? new Date(x.at).toLocaleString() : ''}`.toLowerCase().includes(eventSearch.toLowerCase()))
      const selectEvent = entry => {
        invalidate(); setForm(old => ({ ...old, diagnosticId: entry?.id || '', ...(entry?.model ? { model: entry.model } : {}), ...(Number.isSafeInteger(entry?.at) ? { occurredAt: new Date(entry.at - new Date(entry.at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) } : {}) }))
      }
      // 缓存大日志与附件脱敏预览，避免表单每次输入都在 render 内同步执行 MB 级正则脱敏
      const localCandidatePreview = React.useMemo(
        () => localCandidate ? feedbackKit.redact(JSON.stringify(feedbackKit.logs(localCandidate.report, false), null, 2)) : '',
        [localCandidate]
      )
      const redactedAttachments = React.useMemo(
        () => attachments.map(item => feedbackKit.redact(item.text)),
        [attachments]
      )
      return h('div', { style: { display: 'grid', gap: 14, color: 'var(--cb-text)' } },
        !embedded ? h(SectionHeading, { kind: 'feedback', hint: h(Hint, { label: t('hintShow') }, t('feedbackIntro')) }, t('feedbackTitle')) : null,
        h('div', { className: 'cb-tier-legend' },
          ...['required', 'recommended', 'optional'].map(tier => h('span', { key: tier, style: { display: 'inline-flex', alignItems: 'center' } }, mark(tier), t('feedbackTier' + tier))),
          h('span', { style: { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 } }, h(Hint, { label: t('hintShow') }, t('feedbackRequired')), h(Chip, { tone: 'brand' }, t('feedbackRegion') + t(region)))),
        dirty ? h(Notice, null, t('feedbackDraftConfig')) : null,
        h('section', { 'aria-label': t('feedbackLogSource'), className: 'cb-fb-block' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('strong', { className: 'cb-fb-block-title' }, t('feedbackLogSource')),
            h('button', { type: 'button', disabled: busy || logLoading, className: 'cb-btn cb-btn-sm', onClick: useAutomaticLog }, t(localReport ? 'feedbackUseAuto' : 'feedbackRefresh'))),
          h('div', { role: 'status', style: { fontSize: 12.5, color: T_MUTED } }, localReport ? t('feedbackLocalActive') : logLoading ? t('feedbackAutoLoading') : available ? t('feedbackAutoReady') : t('feedbackNoLogs')),
          h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } },
              mark('optional'), t('feedbackReplaceLogs'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))),
            h('div', { className: 'cb-details-body', style: { padding: '8px 12px 12px' } },
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: T_MUTED } }, h(Hint, { label: t('hintShow') }, t('feedbackLocalNote')), t('feedbackDropHint')),
              h('label', { className: 'cb-dropzone' },
                h(Icon, { kind: 'upload', size: 15 }),
                h('span', null, t('feedbackReplaceLogs')),
                h('input', { type: 'file', accept: '.json', disabled: busy, 'aria-label': t('feedbackReplaceLogs'), onChange: chooseLocalLog })),
              localCandidate ? h('div', { style: { display: 'grid', gap: 8 } },
                h(Notice, null, t('feedbackLocalPreview') + localCandidate.report.entries.length),
                h('pre', { className: 'cb-input cb-mono', style: { margin: 0, padding: '8px 10px', maxHeight: 200, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 11.5 } }, localCandidatePreview),
                !localCandidate.regionVerified ? h('label', { style: rowStyle }, h('input', { type: 'checkbox', checked: localConfirmed, onChange: e => setLocalConfirmed(e.target.checked) }), t('feedbackLocalConfirm')) : null,
                h('button', { type: 'button', disabled: busy || !localCandidate.regionVerified && !localConfirmed, className: 'cb-btn cb-btn-sm cb-btn-primary', style: { justifySelf: 'start' }, onClick: useLocalLog }, t('feedbackApplyLocal'))) : null)),
          h('details', { className: 'cb-details-card' },
            h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5, overflowWrap: 'anywhere' } },
              mark('recommended'), t('feedbackEvent'), ' · ', selectedEvent ? `${selectedEvent.model || '?'} / ${selectedEvent.errorCode || selectedEvent.state}` : t('feedbackEventNone'),
              h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))),
            h('div', { className: 'cb-details-body', style: { padding: '8px 12px 12px' } },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
                h('input', { type: 'search', className: 'cb-input', value: eventSearch, 'aria-label': t('feedbackEventSearch'), placeholder: t('feedbackEventSearch'), onChange: e => setEventSearch(e.target.value), style: { flex: '1 1 180px', minHeight: 28, fontSize: 12 } }),
                h('label', { style: { ...rowStyle, fontSize: 12 } }, h('input', { type: 'checkbox', checked: showAllEvents, onChange: e => setShowAllEvents(e.target.checked) }), t('feedbackShowAll')),
                h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-ghost', onClick: () => selectEvent(null) }, t('feedbackEventNone'))),
              h('ul', { 'aria-label': t('feedbackEvent'), style: { margin: 0, padding: 0, listStyle: 'none', maxHeight: 260, overflowY: 'auto', border: '1px solid var(--cb-border)', borderRadius: 6, background: 'var(--cb-bg-surface)', color: T_TEXT } },
                ...visibleEvents.map(entry => h('li', { key: entry.id }, h('button', { type: 'button', disabled: busy, 'aria-pressed': selectedEvent?.id === entry.id, onClick: () => selectEvent(entry), style: { borderRadius: 0, border: 'none', borderBottom: '1px solid var(--cb-border-subtle)', padding: '7px 10px', width: '100%', textAlign: 'left', display: 'grid', gap: 2, whiteSpace: 'normal', overflowWrap: 'anywhere', cursor: 'pointer', color: T_TEXT, background: selectedEvent?.id === entry.id ? 'var(--cb-brand-soft)' : 'transparent' } },
                  h('span', { style: { fontSize: 12.5 } }, `${entry.at ? new Date(entry.at).toLocaleString() : '?'} · ${entry.model || '?'} · ${entry.errorCode || entry.state}`), h('code', { className: 'cb-mono', style: { fontSize: 11.5, color: T_MUTED } }, entry.id)))),
                !visibleEvents.length ? h('li', { style: { padding: 12, color: T_MUTED, fontSize: 12 } }, t('feedbackNoEvents')) : null))),
          logTools ? h('details', { className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, mark('optional'), t('feedbackLogTools'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('div', { className: 'cb-details-body' }, h(Hint, { label: t('hintShow') }, t('feedbackLogToolsNote')), logTools)) : null),
        h('div', { className: 'cb-fb-block' },
          h('h4', { className: 'cb-fb-block-title', style: { display: 'inline-flex', alignItems: 'center' } }, mark('required'), t('feedbackTierrequired')),
          field('title'),
          field('actual', true),
          h('div', { style: { display: 'grid', gap: 6 } },
            h('span', { className: 'cb-form-label', style: { color: T_TEXT } }, mark('required'), t('feedbackScreenshots'), h(Hint, { label: t('hintShow') }, [t('feedbackScreenshotNote'), t('feedbackPrivacy')].join(' '))),
            h('label', { className: 'cb-dropzone' },
              h(Icon, { kind: 'upload', size: 15 }),
              h('span', null, t('feedbackDropHint')),
              h('input', { type: 'file', multiple: true, required: true, accept: 'image/png,image/jpeg,image/webp', disabled: busy, onChange: choosePictures, 'aria-label': t('feedbackScreenshots') }))),
          pictures.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 } }, ...pictures.map((item, i) => h('div', { key: item.url, className: 'cb-card', style: { padding: 10, display: 'grid', gap: 8 } }, h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, h('img', { src: item.url, alt: translate(t, 'feedbackScreenshotAlt', { index: i + 1 }), style: { width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 4 } })), h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', onClick: () => { invalidate(); setPictures(old => old.filter(x => x !== item)); URL.revokeObjectURL(item.url); urls.current.delete(item.url) } }, t('feedbackRemove'))))) : null),
        h('details', { className: 'cb-details-card' },
          h('summary', { className: 'cb-details-summary' }, mark('recommended'), t('feedbackTierrecommended'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body', style: { paddingTop: 10, gap: 12 } }, ...['steps', 'expected', 'errorText', 'occurredAt', 'dshVersion', 'model', 'sessionId', 'diagnosticId', 'tool', 'context', 'frequency'].map(key => field(key, ['steps', 'expected', 'errorText', 'tool', 'context'].includes(key))))),
        h('details', { className: 'cb-details-card' },
          h('summary', { className: 'cb-details-summary' }, mark('optional'), t('feedbackTieroptional'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 13 }))),
          h('div', { className: 'cb-details-body', style: { paddingTop: 10, gap: 12 } },
            ...['missingReason', 'network', 'workaround'].map(key => field(key, true)),
            h('div', { style: { display: 'grid', gap: 6 } },
              h('div', { style: { ...rowStyle, gap: 6 } }, mark('optional'), h('span', { style: { fontSize: 12.5, fontWeight: 500 } }, t('feedbackAttachments')), h(Hint, { label: t('hintShow') }, t('feedbackAttachmentNote'))),
              h('label', { className: 'cb-dropzone' },
                h(Icon, { kind: 'upload', size: 15 }),
                h('span', null, t('feedbackDropHint')),
                h('input', { type: 'file', multiple: true, accept: '.txt,.md,.json,.log', disabled: busy, onChange: chooseAttachments, 'aria-label': t('feedbackAttachments') }))),
            ...attachments.map((item, i) => h('div', { key: item.id || `att-${i}`, className: 'cb-card', style: { padding: '8px 12px', display: 'grid', gap: 8 } }, h('details', null, h('summary', { style: { cursor: 'pointer', fontSize: 12.5, fontWeight: 500 } }, `context-${i + 1}.txt`), h('pre', { className: 'cb-input cb-mono', style: { margin: '8px 0 0', padding: '8px 10px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 220, overflow: 'auto', fontSize: 11.5 } }, redactedAttachments[i] ?? '')), h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-sm cb-btn-danger-ghost', style: { justifySelf: 'start' }, onClick: () => { invalidate(); setAttachments(old => old.filter((_, j) => j !== i)) } }, t('feedbackRemove')))),
            h('div', { style: { ...rowStyle, gap: 6 } }, mark('optional'), h('label', { style: rowStyle }, h('input', { type: 'checkbox', checked: detailed, disabled: busy, onChange: e => { invalidate(); setDetailed(e.target.checked) } }), t('feedbackDetail')), h(Hint, { label: t('hintShow') }, t('feedbackDetailNote'))))),
        h('div', { className: 'cb-fb-block' },
          h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' } },
            h('h4', { className: 'cb-fb-block-title' }, t('feedbackReviewStep')),
            h('button', { type: 'button', disabled: busy, className: 'cb-btn cb-btn-primary', onClick: prepare }, t(busy ? 'feedbackBusy' : 'feedbackPrepare'))),
          message ? h('div', { role: 'status', 'aria-live': 'polite', style: { fontSize: 12.5, color: T_MUTED, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, message) : null),
        prepared ? h('section', { 'aria-label': t('feedbackPreview'), className: 'cb-section' },
          h('h4', { className: 'cb-fb-block-title' }, t('feedbackPreview')),
          h(Notice, null, t('feedbackPreviewNote')),
          h('h4', { className: 'cb-fb-block-title' }, t('feedbackGaps')),
          h('ul', { style: { margin: 0, paddingLeft: 18, fontSize: 12.5, display: 'grid', gap: 4 } }, ...prepared.gaps.map((gap, i) => h('li', { key: i, style: { overflowWrap: 'anywhere' } }, gap))),
          h('details', { open: true, className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, t('feedbackFileList'), h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('ul', { style: { margin: 0, padding: '8px 16px 12px 28px', display: 'grid', gap: 4 } }, ...prepared.manifest.files.map(file => h('li', { key: file.path, className: 'cb-mono', style: { overflowWrap: 'anywhere', fontSize: 11.5 } }, translate(t, 'feedbackFileItem', { path: file.path, bytes: file.bytes, sha: file.sha256 }))))),
          ...prepared.files.filter(file => typeof file.data === 'string').map(file => h('details', { key: file.name, className: 'cb-details-card' }, h('summary', { className: 'cb-details-summary', style: { padding: '9px 12px', fontSize: 12.5 } }, file.name, h('span', { style: { marginLeft: 'auto' } }, h(Chevron, { size: 12 }))), h('pre', { className: 'cb-input cb-mono', style: { margin: '0 12px 12px', padding: '8px 10px', width: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'auto', maxHeight: 320, fontSize: 11.5 } }, file.data))),
          h('label', { style: { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5 } }, h('input', { type: 'checkbox', checked: consent, disabled: busy, onChange: e => setConsent(e.target.checked) }), t('feedbackConsent')),
          h('button', { type: 'button', disabled: busy || !consent, className: 'cb-btn cb-btn-primary', style: { justifySelf: 'start' }, onClick: download }, t('feedbackDownload'))) : null)
    }

