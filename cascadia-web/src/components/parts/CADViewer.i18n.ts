// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadingSides: 'Loading {{sides}}…',
    sideFailed: 'Side {{side}} failed to load',
    bothFailed: 'Both models failed to load',
  },
  'zh-CN': {
    loadingSides: '加载 {{sides}} 中...',
    sideFailed: '{{side}} 侧加载失败',
    bothFailed: '两个模型均加载失败',
  },
} as const

export const cadViewer_i18n_namespace = bundle('parts.cadViewer', messages)

declare global {
  interface I18nResources {
    'parts.cadViewer': typeof messages.en
  }
}
