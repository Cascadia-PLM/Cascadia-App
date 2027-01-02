// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    app: 'App',
    connectedBy: 'Connected by',
    access: 'Access',
    connected: 'Connected',
    signInAgainBy: 'Sign in again by',
    readAndMakeChanges: 'Read and make changes',
    readOnly: 'Read only',
    noLimit: 'No limit',
    needsSignIn: 'Needs sign-in',
    disconnectTitle: 'Disconnect {{name}}?',
    disconnectDescription:
      'It loses access to Cascadia at once. Connecting it again means signing in again.',
    disconnect: 'Disconnect',
  },
  'zh-CN': {
    app: '应用',
    connectedBy: '连接者',
    access: '访问权限',
    connected: '连接时间',
    signInAgainBy: '需重新登录时间',
    readAndMakeChanges: '读取并做出更改',
    readOnly: '只读',
    noLimit: '无限制',
    needsSignIn: '需要登录',
    disconnectTitle: '断开 {{name}}？',
    disconnectDescription:
      '它将立即失去对 Cascadia 的访问权限。再次连接意味着需要重新登录。',
    disconnect: '断开连接',
  },
} as const

export const connectedAppsTable_i18n_namespace = bundle(
  'components.connectedApps.table',
  messages,
)

declare global {
  interface I18nResources {
    'components.connectedApps.table': typeof messages.en
  }
}
