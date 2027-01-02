// 零依赖轻量 DOM 测试适配层：基于 react-dom/client（createRoot）与 React.act，兼容 React 18.3 与 React 19。
import React from 'react'
import { createRoot } from 'react-dom/client'

const SVG_NS = 'http://www.w3.org/2000/svg'

class MiniEventTarget {
  constructor() {
    this._listeners = new Map()
  }

  addEventListener(type, listener) {
    if (typeof listener !== 'function') return
    let set = this._listeners.get(type)
    if (!set) {
      set = new Set()
      this._listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type, listener) {
    this._listeners.get(type)?.delete(listener)
  }

  dispatchEvent(event) {
    if (!event) return true
    event.target ??= this
    if (typeof event.stopPropagation !== 'function') {
      event.stopPropagation = function () { this.cancelBubble = true }
    }
    if (typeof event.stopImmediatePropagation !== 'function') {
      event.stopImmediatePropagation = function () { this.cancelBubble = true; this._immediatePropagationStopped = true }
    }
    let cur = this
    while (cur) {
      event.currentTarget = cur
      const set = cur._listeners?.get(event.type)
      if (set) {
        for (const fn of [...set]) {
          fn.call(cur, event)
          if (event._immediatePropagationStopped) break
        }
      }
      if (!event.bubbles || event.cancelBubble) break
      cur = cur.parentNode
    }
    return !event.defaultPrevented
  }
}

function matchesSimpleSelector(el, token) {
  if (!el || el.nodeType !== 1 || !token) return false
  let rest = token.trim()
  if (!rest || rest === '*') return true
  const tagMatch = /^[a-zA-Z][a-zA-Z0-9_-]*/u.exec(rest)
  if (tagMatch) {
    if (String(el.tagName || el.nodeName || '').toLowerCase() !== tagMatch[0].toLowerCase()) return false
    rest = rest.slice(tagMatch[0].length)
  }
  while (rest.length > 0) {
    if (rest.startsWith('#')) {
      const m = /^#([a-zA-Z0-9_-]+)/u.exec(rest)
      if (!m || el.id !== m[1]) return false
      rest = rest.slice(m[0].length)
      continue
    }
    if (rest.startsWith('.')) {
      const m = /^\.([a-zA-Z0-9_-]+)/u.exec(rest)
      const classes = String(el.className || '').split(/\s+/u).filter(Boolean)
      if (!m || !classes.includes(m[1])) return false
      rest = rest.slice(m[0].length)
      continue
    }
    if (rest.startsWith('[')) {
      const m = /^\[([a-zA-Z0-9_:-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/u.exec(rest)
      if (!m) return false
      const attrVal = el.getAttribute(m[1])
      if (attrVal === null) return false
      const expected = m[2] ?? m[3] ?? m[4]
      if (expected !== undefined && attrVal !== expected) return false
      rest = rest.slice(m[0].length)
      continue
    }
    return false
  }
  return true
}

function matchesChain(el, parts, root) {
  if (!parts.length || !matchesSimpleSelector(el, parts[parts.length - 1])) return false
  let cur = el.parentElement
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let matched = false
    while (cur && cur !== root) {
      if (matchesSimpleSelector(cur, parts[i])) {
        matched = true
        cur = cur.parentElement
        break
      }
      cur = cur.parentElement
    }
    if (!matched) return false
  }
  return true
}

function splitSelectorAware(input, onComma) {
  const out = []
  let cur = ''
  let quote = ''
  let bracketDepth = 0
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if (quote) {
      cur += ch
      if (ch === '\\' && i + 1 < input.length) {
        i += 1
        cur += input[i]
      } else if (ch === quote) {
        quote = ''
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
      continue
    }
    if (ch === '[') {
      bracketDepth += 1
      cur += ch
      continue
    }
    if (ch === ']') {
      if (bracketDepth > 0) bracketDepth -= 1
      cur += ch
      continue
    }
    if (bracketDepth === 0 && (onComma ? ch === ',' : /\s/u.test(ch))) {
      const trimmed = cur.trim()
      if (trimmed) out.push(trimmed)
      cur = ''
      continue
    }
    cur += ch
  }
  const tail = cur.trim()
  if (tail) out.push(tail)
  return out
}

function querySubtree(root, selector, firstOnly = false) {
  const groups = splitSelectorAware(String(selector ?? ''), true)
    .map((s) => splitSelectorAware(s, false))
    .filter((parts) => parts.length > 0)
  if (!groups.length) return firstOnly ? null : []
  const matches = []
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 1) {
        if (groups.some((parts) => matchesChain(child, parts, root))) {
          if (firstOnly) return child
          matches.push(child)
        }
        const hit = walk(child)
        if (firstOnly && hit) return hit
      }
    }
    return null
  }
  const hit = walk(root)
  return firstOnly ? hit : matches
}

class MiniNode extends MiniEventTarget {
  constructor(nodeType, nodeName, ownerDocument = null) {
    super()
    this.nodeType = nodeType
    this.nodeName = nodeName
    this.ownerDocument = ownerDocument
    this.parentNode = null
    this.childNodes = []
  }

  get firstChild() { return this.childNodes[0] ?? null }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null }
  get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null }
  get previousSibling() {
    if (!this.parentNode) return null
    const idx = this.parentNode.childNodes.indexOf(this)
    return idx > 0 ? this.parentNode.childNodes[idx - 1] : null
  }
  get nextSibling() {
    if (!this.parentNode) return null
    const idx = this.parentNode.childNodes.indexOf(this)
    return idx >= 0 && idx < this.parentNode.childNodes.length - 1 ? this.parentNode.childNodes[idx + 1] : null
  }

  getRootNode() {
    let cur = this
    while (cur.parentNode) cur = cur.parentNode
    return cur
  }

  contains(other) {
    let cur = other
    while (cur) {
      if (cur === this) return true
      cur = cur.parentNode
    }
    return false
  }

  appendChild(child) {
    return this.insertBefore(child, null)
  }

  insertBefore(child, refNode) {
    if (child.nodeType === 11) {
      for (const item of [...child.childNodes]) this.insertBefore(item, refNode)
      return child
    }
    if (child.parentNode) child.parentNode.removeChild(child)
    const idx = refNode ? this.childNodes.indexOf(refNode) : -1
    if (idx >= 0) this.childNodes.splice(idx, 0, child)
    else this.childNodes.push(child)
    child.parentNode = this
    return child
  }

  removeChild(child) {
    const idx = this.childNodes.indexOf(child)
    if (idx >= 0) {
      this.childNodes.splice(idx, 1)
      child.parentNode = null
    }
    return child
  }

  cloneNode(deep = false) {
    const copy = new MiniNode(this.nodeType, this.nodeName, this.ownerDocument)
    if (deep) {
      for (const child of this.childNodes) copy.appendChild(child.cloneNode(true))
    }
    return copy
  }
}

class MiniText extends MiniNode {
  constructor(data, ownerDocument) {
    super(3, '#text', ownerDocument)
    this._data = String(data ?? '')
  }
  get data() { return this._data }
  set data(v) { this._data = String(v ?? '') }
  get nodeValue() { return this._data }
  set nodeValue(v) { this._data = String(v ?? '') }
  get textContent() { return this._data }
  set textContent(v) { this._data = String(v ?? '') }
  cloneNode() { return new MiniText(this._data, this.ownerDocument) }
}

class MiniComment extends MiniNode {
  constructor(data, ownerDocument) {
    super(8, '#comment', ownerDocument)
    this._data = String(data ?? '')
  }
  get data() { return this._data }
  set data(v) { this._data = String(v ?? '') }
  get nodeValue() { return this._data }
  set nodeValue(v) { this._data = String(v ?? '') }
  get textContent() { return this._data }
  set textContent(v) { this._data = String(v ?? '') }
  cloneNode() { return new MiniComment(this._data, this.ownerDocument) }
}

class MiniDocumentFragment extends MiniNode {
  constructor(ownerDocument) {
    super(11, '#document-fragment', ownerDocument)
  }
}

class MiniStyle {
  constructor() {
    this._props = new Map()
  }
  setProperty(name, value) {
    if (value === '' || value === null || value === undefined) this._props.delete(name)
    else this._props.set(name, String(value))
  }
  removeProperty(name) {
    const prev = this._props.get(name) ?? ''
    this._props.delete(name)
    return prev
  }
  getPropertyValue(name) {
    return this._props.get(name) ?? ''
  }
  get cssText() {
    return [...this._props.entries()].map(([k, v]) => `${k}: ${v}`).join('; ')
  }
  set cssText(val) {
    this._props.clear()
    for (const part of String(val ?? '').split(';')) {
      const idx = part.indexOf(':')
      if (idx > 0) this._props.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim())
    }
  }
}

function createStyleProxy() {
  const backing = new MiniStyle()
  return new Proxy(backing, {
    get(target, prop) {
      if (prop in target) return typeof target[prop] === 'function' ? target[prop].bind(target) : target[prop]
      return target._props.get(prop) ?? ''
    },
    set(target, prop, value) {
      if (prop === 'cssText') {
        target.cssText = value
        return true
      }
      target.setProperty(String(prop), value)
      return true
    }
  })
}

class MiniElement extends MiniNode {
  constructor(tagName, ownerDocument, namespaceURI = 'http://www.w3.org/1999/xhtml') {
    const raw = String(tagName)
    const upper = namespaceURI === SVG_NS ? raw : raw.toUpperCase()
    super(1, upper, ownerDocument)
    this._rawTagName = raw
    this.tagName = upper
    this.localName = raw.toLowerCase()
    this.namespaceURI = namespaceURI
    this._attrs = new Map()
    this.style = createStyleProxy()
    this.dataset = {}
    this.value = ''
    this.defaultValue = ''
    this.checked = false
    this.defaultChecked = false
    this.disabled = false
    this.selected = false
    this.multiple = false
    this.readOnly = false
    this.type = ''
  }

  setAttribute(name, value) {
    const key = String(name)
    const str = String(value)
    this._attrs.set(key, str)
    if (key === 'class') this._className = str
    else if (key === 'id') this._id = str
    else if (key === 'type') this.type = str
    else if (key === 'value') this.value = str
    else if (key === 'checked') this.checked = true
    else if (key === 'disabled') this.disabled = true
    else if (key === 'selected') this.selected = true
    else if (key === 'readonly') this.readOnly = true
  }

  setAttributeNS(_ns, name, value) {
    this.setAttribute(name, value)
  }

  getAttribute(name) {
    return this._attrs.get(String(name)) ?? null
  }

  hasAttribute(name) {
    return this._attrs.has(String(name))
  }

  removeAttribute(name) {
    const key = String(name)
    this._attrs.delete(key)
    if (key === 'class') this._className = ''
    else if (key === 'id') this._id = ''
    else if (key === 'checked') this.checked = false
    else if (key === 'disabled') this.disabled = false
    else if (key === 'selected') this.selected = false
    else if (key === 'readonly') this.readOnly = false
  }

  get className() { return this._className ?? this._attrs.get('class') ?? '' }
  set className(v) {
    const str = String(v ?? '')
    this._className = str
    this._attrs.set('class', str)
  }

  get id() { return this._id ?? this._attrs.get('id') ?? '' }
  set id(v) {
    const str = String(v ?? '')
    this._id = str
    this._attrs.set('id', str)
  }

  get options() {
    const list = []
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (child.localName === 'option') list.push(child)
          else walk(child)
        }
      }
    }
    walk(this)
    return list
  }

  get innerHTML() { return '' }
  set innerHTML(val) {
    if (val === '' || val === null || val === undefined) {
      for (const child of this.childNodes) child.parentNode = null
      this.childNodes = []
    }
  }

  get textContent() {
    return this.childNodes.map((c) => c.nodeType === 8 ? '' : c.textContent).join('')
  }

  set textContent(val) {
    for (const child of this.childNodes) child.parentNode = null
    this.childNodes = []
    const str = String(val ?? '')
    if (str) this.appendChild(this.ownerDocument.createTextNode(str))
  }

  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this
  }

  blur() {
    if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body
  }

  click() {
    this.dispatchEvent({
      type: 'click',
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      cancelBubble: false,
      preventDefault() { this.defaultPrevented = true },
      stopPropagation() { this.cancelBubble = true },
      stopImmediatePropagation() { this.cancelBubble = true; this._immediatePropagationStopped = true }
    })
  }

  select() {}
  setSelectionRange() {}
  getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 } }
  querySelector(selector) { return querySubtree(this, selector, true) }
  querySelectorAll(selector) { return querySubtree(this, selector, false) }
}

class MiniHTMLElement extends MiniElement {}
class MiniSVGElement extends MiniElement {
  constructor(tagName, ownerDocument) {
    super(tagName, ownerDocument, SVG_NS)
  }
}
class MiniHTMLIFrameElement extends MiniHTMLElement {}

class MiniDocument extends MiniNode {
  constructor() {
    super(9, '#document', null)
    this.ownerDocument = this
    this.compatMode = 'CSS1Compat'
    this.readyState = 'complete'
    this.documentElement = new MiniHTMLElement('html', this)
    this.head = new MiniHTMLElement('head', this)
    this.body = new MiniHTMLElement('body', this)
    this.documentElement.appendChild(this.head)
    this.documentElement.appendChild(this.body)
    this.childNodes.push(this.documentElement)
    this.documentElement.parentNode = this
    this.activeElement = this.body
    this.defaultView = null
  }

  createElement(tagName) {
    const lower = String(tagName).toLowerCase()
    if (lower === 'iframe') return new MiniHTMLIFrameElement(tagName, this)
    return new MiniHTMLElement(tagName, this)
  }

  createElementNS(ns, tagName) {
    if (ns === SVG_NS) return new MiniSVGElement(tagName, this)
    return new MiniElement(tagName, this, ns)
  }

  createTextNode(text) { return new MiniText(text, this) }
  createComment(data) { return new MiniComment(data, this) }
  createDocumentFragment() { return new MiniDocumentFragment(this) }
  createEvent() {
    return {
      type: '',
      bubbles: true,
      cancelable: true,
      defaultPrevented: false,
      cancelBubble: false,
      initEvent(type, bubbles = true, cancelable = true) {
        this.type = type
        this.bubbles = bubbles
        this.cancelable = cancelable
      },
      preventDefault() { this.defaultPrevented = true },
      stopPropagation() { this.cancelBubble = true },
      stopImmediatePropagation() { this.cancelBubble = true; this._immediatePropagationStopped = true }
    }
  }

  getElementById(id) {
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === 1) {
          if (child.id === id) return child
          const hit = walk(child)
          if (hit) return hit
        }
      }
      return null
    }
    return walk(this.documentElement)
  }

  querySelector(selector) { return querySubtree(this.documentElement, selector, true) }
  querySelectorAll(selector) { return querySubtree(this.documentElement, selector, false) }
}

let installedDom = null

function ensureDom() {
  if (installedDom) return installedDom
  const document = new MiniDocument()
  const windowObj = new MiniEventTarget()
  Object.assign(windowObj, {
    document,
    Node: MiniNode,
    Element: MiniElement,
    HTMLElement: MiniHTMLElement,
    SVGElement: MiniSVGElement,
    HTMLIFrameElement: MiniHTMLIFrameElement,
    Text: MiniText,
    Comment: MiniComment,
    DocumentFragment: MiniDocumentFragment,
    location: { href: 'http://localhost/', protocol: 'http:', host: 'localhost', hostname: 'localhost', pathname: '/' },
    history: { pushState() {}, replaceState() {} },
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    navigator: globalThis.navigator ?? { userAgent: 'node-test' },
    HTMLInputElement: MiniHTMLElement,
    HTMLTextAreaElement: MiniHTMLElement,
    HTMLSelectElement: MiniHTMLElement,
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: (id) => clearTimeout(id)
  })
  document.defaultView = windowObj
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  globalThis.window = windowObj
  globalThis.document = document
  globalThis.Node = MiniNode
  globalThis.Element = MiniElement
  globalThis.HTMLElement = MiniHTMLElement
  globalThis.SVGElement = MiniSVGElement
  globalThis.HTMLIFrameElement = MiniHTMLIFrameElement
  installedDom = { document, window: windowObj }
  return installedDom
}

function getReactProps(el) {
  const key = Object.keys(el).find((k) => k.startsWith('__reactProps$'))
  return key ? (el[key] ?? {}) : {}
}

function serializeProps(props) {
  const out = {}
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'children' || k === 'ref' || k === 'key' || typeof v === 'function' || typeof v === 'symbol') continue
    out[k] = v
  }
  return out
}

function nodeToJson(el) {
  const children = []
  for (const child of el.childNodes) {
    if (child.nodeType === 3) children.push(child.nodeValue)
    else if (child.nodeType === 1) children.push(nodeToJson(child))
  }
  return {
    type: el._rawTagName ?? el.localName,
    props: serializeProps(getReactProps(el)),
    children: children.length > 0 ? children : null
  }
}

const wrapperCache = new WeakMap()

class TestNode {
  constructor(el, rootContainer) {
    this._dom = el
    this._rootContainer = rootContainer
  }

  get type() {
    return this._dom._rawTagName ?? this._dom.localName
  }

  get props() {
    return getReactProps(this._dom)
  }

  get parent() {
    const p = this._dom.parentNode
    if (!p || p.nodeType !== 1 || p === this._rootContainer) return null
    return wrapNode(p, this._rootContainer)
  }

  get children() {
    const out = []
    for (const child of this._dom.childNodes) {
      if (child.nodeType === 3) out.push(child.nodeValue)
      else if (child.nodeType === 1) out.push(wrapNode(child, this._rootContainer))
    }
    return out
  }

  findAll(predicate) {
    const out = []
    const walk = (el, includeSelf) => {
      const wrapped = wrapNode(el, this._rootContainer)
      if (includeSelf && predicate(wrapped)) out.push(wrapped)
      for (const child of el.childNodes) {
        if (child.nodeType === 1) walk(child, true)
      }
    }
    walk(this._dom, this._dom !== this._rootContainer)
    return out
  }

  find(predicate) {
    const list = this.findAll(predicate)
    if (list.length === 0) throw new Error('No instances found matching predicate')
    return list[0]
  }

  findAllByType(type) {
    return this.findAll((node) => node.type === type)
  }

  findByType(type) {
    const list = this.findAllByType(type)
    if (list.length === 0) throw new Error(`No instances found with node type: "${String(type)}"`)
    return list[0]
  }

  findAllByProps(props) {
    return this.findAll((node) => Object.entries(props || {}).every(([k, v]) => node.props?.[k] === v))
  }

  findByProps(props) {
    const list = this.findAllByProps(props)
    if (list.length === 0) throw new Error(`No instances found with props: ${JSON.stringify(props)}`)
    return list[0]
  }
}

function wrapNode(el, rootContainer) {
  let wrapped = wrapperCache.get(el)
  if (!wrapped) {
    wrapped = new TestNode(el, rootContainer)
    wrapperCache.set(el, wrapped)
  }
  return wrapped
}

export const act = React.act

export function create(element) {
  const { document } = ensureDom()
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  root.render(element)
  return {
    get root() {
      return wrapNode(container, container)
    },
    toJSON() {
      const items = []
      for (const child of container.childNodes) {
        if (child.nodeType === 3) items.push(child.nodeValue)
        else if (child.nodeType === 1) items.push(nodeToJson(child))
      }
      if (items.length === 0) return null
      return items.length === 1 ? items[0] : items
    },
    update(nextElement) {
      root.render(nextElement)
    },
    unmount() {
      root.unmount()
      if (container.parentNode) container.parentNode.removeChild(container)
    }
  }
}

export default { create, act }
