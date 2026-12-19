import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// The settings page used to print every rule and background explanation as body
// text, which buried the controls. Explanations now collapse behind a small
// inline info glyph, and the glyph must always ride on a row that already
// carries something else -- a glyph floating alone on its own line is exactly
// the regression the user rejected. These assertions pin both halves of that
// contract so a later edit cannot quietly re-flood the page, hide a warning, or
// leave a lone icon behind.
const client = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
const cn = await readFile(new URL('../lib/cn/index.js', import.meta.url), 'utf8')
const intl = await readFile(new URL('../lib/intl/index.js', import.meta.url), 'utf8')

const COLLAPSED = [
  'intro', 'setupNote', 'cliCheckNote', 'accountValidation', 'accountPrivacy',
  'accountGuideSteps', 'accountGuideErrors', 'modelNote', 'timeoutHelp',
  'rewriteClientNamesNote', 'captureRequestSamplesNote', 'imagesHelp',
  'usageNote', 'logsNote', 'regionNote', 'pageEntryHint',
  'feedbackIntro', 'feedbackRequired', 'feedbackScreenshotNote', 'feedbackPrivacy',
  'feedbackAttachmentNote', 'feedbackDetailNote', 'feedbackLogToolsNote', 'feedbackLocalNote'
]

// Explanations the user asked to keep in plain sight: they carry the capability
// and billing caveats, which must be readable without opening anything.
const ALWAYS_VISIBLE = ['saveFirst', 'feedbackReadOnly', 'accountUnsupported', 'toolNote', 'creditsNote', 'accountNote']

const lines = client.split('\n')
const hasLocaleCall = (row, key) => row.includes(`t('${key}')`) || row.includes(`translate(t, '${key}'`)
const rowsWith = (key) => lines.filter((line) => hasLocaleCall(line, key))
// A plain-text summary slot renders the intro without any glyph, so it is not a
// collapsed explanation and must not be judged as one.
const isSummarySlot = (row) => /return t\('intro'\)/u.test(row)

test('long explanations are collapsed behind the inline glyph', () => {
  assert.match(client, /function Hint\(/u)
  assert.ok(client.includes("'aria-expanded'"), 'Hint must expose aria-expanded for assistive technology')
  for (const key of COLLAPSED) {
    const rows = rowsWith(key)
    assert.ok(rows.length > 0, `${key} must still be rendered`)
    assert.ok(rows.some((row) => row.includes('h(Hint') || isSummarySlot(row)), `${key} must be collapsed behind the glyph`)
  }
})

test('no explanation glyph is left alone on its own line', () => {
  const indentOf = (row) => row.length - row.trimStart().length
  // A refactor can put the glyph on its own source line while it still rides the same
  // element as a title. What must never happen is a container that holds the glyph and
  // nothing else, so a sibling child on an adjacent line at the same indentation
  // satisfies the rule and a container without one still fails it.
  const sharesContainerWithSibling = (index) => {
    const indent = indentOf(lines[index])
    for (const step of [-1, 1]) {
      for (let at = index + step; at >= 0 && at < lines.length; at += step) {
        const row = lines[at]
        if (!row.trim()) continue
        const other = indentOf(row)
        if (other < indent) return false
        if (other === indent) return row.trim().endsWith(',')
        break
      }
    }
    return false
  }
  for (const key of COLLAPSED) {
    for (const [index, row] of lines.entries()) {
      if (!hasLocaleCall(row, key) || isSummarySlot(row)) continue
      const calls = (row.match(/h\(/gu) || []).length
      const glyphs = (row.match(/h\(Hint/gu) || []).length
      if (calls - glyphs >= 1) continue
      assert.ok(sharesContainerWithSibling(index), `${key} must share its row with other content: ${row.trim().slice(0, 90)}`)
    }
  }
  // Section-level notes are handed to the heading row itself.
  // Section-level notes ride on the heading row; the heading also owns an
  // `actions` slot so row controls (e.g. refresh) live on that same line instead
  // of a separate toolbar row.
  assert.ok(client.includes('function SectionHeading({ kind, children, hint, actions })'))
  assert.ok(client.includes("style: { marginLeft: 'auto'"), 'heading actions must be right-aligned on the row')
})

test('explanations with billing and capability caveats stay visible', () => {
  for (const key of ALWAYS_VISIBLE) {
    const rows = rowsWith(key)
    assert.ok(rows.length > 0, `${key} must still be rendered`)
    for (const row of rows) {
      assert.equal(row.includes('h(Hint'), false, `${key} must stay visible, not collapsed`)
    }
  }
})

test('the hint body stays mounted so nothing is lost without hover', () => {
  // display-only toggling keeps the text in the render tree: screen readers,
  // touch devices without hover, and source assertions all still see it.
  assert.ok(client.includes("display: open ? 'block' : 'none'"))
})

test('the enabled/total counter is derived, never hard-coded', () => {
  assert.ok(client.includes('const enabledCount = models.filter((item) => !hiddenModels.has(item.id)).length'))
  assert.ok(client.includes('`${modelCounts.enabled} / ${modelCounts.total}`'))
  assert.equal(lines.some((line) => line.includes('statModels') && /['"]\d+\s*\/\s*\d+['"]/u.test(line)), false)
})

test('both regions fall back from an unusable model instead of failing the request', async () => {
  const { readFile } = await import('node:fs/promises')
  const sharedRegion = await readFile(new URL('../lib/shared/region-index.js', import.meta.url), 'utf8')
  assert.ok(sharedRegion.includes('runtimeStatus.modelFallback ='), 'region-index must record the fallback')
  assert.ok(sharedRegion.includes('enabledModel(current.model)'), 'region-index must prefer the configured default model')
  assert.ok(sharedRegion.includes('!hiddenModels.has(id)'), 'region-index must respect the disabled-model set')
  for (const [name, source] of [['cn', cn], ['intl', intl]]) {
    assert.ok(source.includes('createRegionPlugin('), `${name} must use shared createRegionPlugin`)
  }
})

test('the hint popover is out of flow so hovering cannot flicker the glyph', () => {
  // Regression: an in-flow column body grew the wrapper on hover, re-centring the
  // 16px glyph in its row and sliding it out from under the cursor (mouseleave ->
  // close -> slide back -> mouseenter -> open, forever). The wrapper must keep a
  // constant box and the body must be an absolute popover.
  assert.ok(client.includes("position: 'relative', verticalAlign: 'middle'"), 'Hint wrapper must be a constant-size relative box')
  assert.ok(client.includes("display: open ? 'block' : 'none', position: 'fixed'"), 'Hint body must be an out-of-flow fixed popover so ancestor overflow cannot clip it')
  assert.ok(client.includes("background: 'var(--cb-bg-elevated)', color: 'var(--cb-text)'"), 'popover must use the matched elevated background and text token pair')
  const hint = client.slice(client.indexOf('function Hint('), client.indexOf('const PANEL_ID'))
  const beforeButton = hint.slice(0, hint.indexOf("h('button'"))
  assert.ok(beforeButton.includes('onMouseEnter'), 'hover must be handled on the wrapper, so moving into the popover keeps it open')
})
