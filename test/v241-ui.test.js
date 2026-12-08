import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')

test('v2.4.1/v2.4.3 UI: client.js 具备无头安全降级、Toast 动态避让、只读禁用与 Hint 冒泡阻止', async () => {
  const client = await readFile(path.join(ROOT, 'lib/client.js'), 'utf8')
  assert.ok(client.includes('let cbStyleRefs = 0'), 'useScopedStyles 应维护引用计数')
  assert.ok(client.includes("if (cbStyleRefs === 0) document.getElementById(CB_STYLE_ID)?.remove?.()"), '卸载归零应移除样式标签')
  assert.ok(client.includes('e.preventDefault(); e.stopPropagation(); setPinned'), 'Hint 按钮应阻止 summary 折叠冒泡')
  assert.ok(client.includes("maxWidth: 'min(460px, calc(100vw - 40px))'"), 'Toast 应受视口宽度约束')
  assert.ok(client.includes('bottom: dirty && !readOnly ? 76 : 20'), 'Toast 应避让未保存浮动条')
  assert.ok(client.includes('disabled: busy || !!action || readOnly'), 'textInput 应默认透传只读禁用')
  assert.ok(client.includes("title: entries.length === 0 ? t('logConsoleEmpty') : t('noMatchingLogs')"), '空日志应区分 logConsoleEmpty 与 noMatchingLogs')
})
