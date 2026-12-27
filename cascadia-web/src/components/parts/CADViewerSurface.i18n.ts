// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed: 'Failed to load CAD model',
    compareLoadFailed: 'Failed to load a model being compared',
  },
  'zh-CN': {
    loadFailed: '加载 CAD 模型失败',
    compareLoadFailed: '加载正在比较的模型失败',
  },
} as const

export const cadViewerSurface_i18n_namespace = bundle(
  'parts.cadViewerSurface',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadViewerSurface': typeof messages.en
  }
}
