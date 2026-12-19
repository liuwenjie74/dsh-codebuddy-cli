window.__ModuleLoader__.load({
  id: 'dsh-codebuddy-cli',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement
    // 与 package.json 的 version 保持一致，由 scripts/sync-version.mjs 改写，请勿手改。
    const PLUGIN_VERSION = '3.0.8'
    // @cli-version-block
    const ACTION_PATH = '/plugins/dsh-codebuddy-cli-cn/actions'
    const DIAGNOSTICS_PATH = '/plugins/dsh-codebuddy-cli-cn/diagnostics'
    const ACCOUNTS_PATH = '/plugins/dsh-codebuddy-cli-cn/accounts'
    // ---- 1. locale tables (generated from locales/*.json; never hand-edited) ----
    // @locales-blocks:main

