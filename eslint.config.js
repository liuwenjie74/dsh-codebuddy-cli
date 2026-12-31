import path from 'node:path'
import globals from 'globals'

// 片段间通过同一闭包包作用域共享的顶层符号（对应 src/client/*.js 拼接契约）
const CLIENT_CROSS_FRAGMENT_SYMBOLS = [
  'module',
  'exports',
  'React',
  'h',
  'PLUGIN_VERSION',
  'ACTION_PATH',
  'DIAGNOSTICS_PATH',
  'ACCOUNTS_PATH',
  'useFormSnapshot',
  'translate',
  'formatTime',
  'redactUserPath',
  'copyText',
  'isStatus',
  'useScopedStyles',
  'T_TEXT',
  'T_MUTED',
  'T_OK',
  'T_WARN',
  'T_DANGER',
  'rowStyle',
  'switchTextStyle',
  'switchTitleStyle',
  'switchSubStyle',
  'Skeleton',
  'EmptyState',
  'SwitchRow',
  'InlineRename',
  'AvatarBadge',
  'Chevron',
  'Switch',
  'Notice',
  'Hint',
  'Icon',
  'SafeExternalLink',
  'SectionHeading',
  'SettingsSection',
  'SettingsDetails',
  'SettingsLauncher',
  'Segmented',
  'Chip',
  'LogTimelineEntry',
  'createFeedbackKit',
  'IssueFeedback',
  'PANEL_ID',
  'CodeBuddySettingsPage',
  'ConnectionTab',
  'ModelsTab',
  'AccountsTab',
  'UsageTrendChart',
  'UsageModelBreakdown',
  'UsageCacheHitRing',
  'UsageTab',
  'LogsTab'
]

// 由 scripts/build-client.mjs 构建期插槽（@cli-version-block / @styles-block / @redact-block / @locales-blocks:*）注入的符号
const CLIENT_SLOT_SYMBOLS = [
  'ACCOUNT_CLI_VERSION',
  'CB_CSS',
  'localeZh',
  'localeEn',
  'intlLocaleZh',
  'intlLocaleEn',
  'feedbackZh',
  'feedbackEn',
  'guidanceZh',
  'guidanceEn',
  'redactPemPrivateKeys',
  'redactCommonSecrets'
]

const CLIENT_SHARED_SET = new Set(CLIENT_CROSS_FRAGMENT_SYMBOLS)
const clientSharedGlobals = Object.fromEntries(
  [...CLIENT_CROSS_FRAGMENT_SYMBOLS, ...CLIENT_SLOT_SYMBOLS].map((name) => [name, 'readonly'])
)

const HEADER_WRAPPER = "window.__ModuleLoader__.load({ id: '_', factory: (_require) => {\n"
const TOP_LEVEL_DECL_RE = /^ {4}(?:(?:async )?function |const |let )/u
const UNUSED_VAR_MSG_RE = /^'([^']+)' is (?:assigned a value but never used|defined but never used)/u

const clientMetaByFile = new Map()

// src/client/*.js 为单闭包拼接片段：00-header.js 与 50-entry.js 各自只包含开/闭括号，
// 通过轻量处理器补齐语法外壳并在 postprocess 仅对顶层跨片段声明豁免 no-unused-vars，
// 函数内部的局部未使用变量、未定义引用与全部逻辑缺陷仍严格报错。
const clientFragmentPlugin = {
  processors: {
    fragment: {
      preprocess(text, filename) {
        const base = path.basename(filename)
        let wrapped = text
        let lineOffset = 0
        if (base === '00-header.js') {
          wrapped = `${text}\n}\n})\n`
        } else if (base === '50-entry.js') {
          wrapped = `${HEADER_WRAPPER}${text}`
          lineOffset = 1
        }
        const topLevelLines = new Set()
        const rawLines = text.split(/\r?\n/u)
        for (let i = 0; i < rawLines.length; i += 1) {
          if (TOP_LEVEL_DECL_RE.test(rawLines[i])) topLevelLines.add(i + 1)
        }
        clientMetaByFile.set(filename, { lineOffset, topLevelLines })
        return [wrapped]
      },
      postprocess(messageLists, filename) {
        const meta = clientMetaByFile.get(filename) ?? { lineOffset: 0, topLevelLines: new Set() }
        clientMetaByFile.delete(filename)
        const messages = messageLists[0] ?? []
        const result = []
        for (const msg of messages) {
          const line = typeof msg.line === 'number' ? msg.line - meta.lineOffset : msg.line
          if (msg.ruleId === 'no-unused-vars' && meta.topLevelLines.has(line)) {
            const m = UNUSED_VAR_MSG_RE.exec(msg.message ?? '')
            if (m && CLIENT_SHARED_SET.has(m[1])) continue
          }
          result.push({
            ...msg,
            line,
            ...(typeof msg.endLine === 'number' ? { endLine: msg.endLine - meta.lineOffset } : {})
          })
        }
        return result
      },
      supportsAutofix: false
    }
  }
}

const CORE_RULES = {
  'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
  'no-undef': 'error',
  'no-dupe-keys': 'error',
  'no-dupe-args': 'error',
  'no-duplicate-case': 'error',
  'no-unreachable': 'error',
  'no-constant-condition': 'error',
  'no-self-assign': 'error',
  'no-self-compare': 'error',
  'no-redeclare': 'error',
  'no-func-assign': 'error',
  'no-class-assign': 'error',
  'no-const-assign': 'error',
  'no-cond-assign': ['error', 'except-parens'],
  'no-sparse-arrays': 'error',
  'no-unexpected-multiline': 'error',
  'no-unsafe-finally': 'error',
  'no-unsafe-negation': 'error',
  'use-isnan': 'error',
  'valid-typeof': 'error',
  'no-debugger': 'error',
  'no-eval': 'error',
  'no-implied-eval': 'error',
  eqeqeq: ['error', 'smart'],
  'no-empty': ['error', { allowEmptyCatch: true }]
}

export default [
  {
    ignores: [
      'node_modules/**',
      'releases/**',
      'coverage/**',
      'lib/client.js'
    ]
  },
  {
    files: ['lib/**/*.js', 'scripts/**/*.{js,mjs}', 'test/**/*.{js,mjs}', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node
      }
    },
    rules: CORE_RULES
  },
  {
    files: ['scripts/**/*.cjs', 'test/**/*.cjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: {
        ...globals.node,
        ...globals.commonjs
      }
    },
    rules: CORE_RULES
  },
  {
    files: ['src/client/*.js'],
    plugins: {
      cbclient: clientFragmentPlugin
    },
    processor: 'cbclient/fragment',
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: {
        ...globals.browser,
        ...clientSharedGlobals
      }
    },
    rules: {
      ...CORE_RULES,
      // 跨片段共享的顶层绑定在单文件视角下会被误判为 redeclare
      'no-redeclare': 'off'
    }
  }
]
