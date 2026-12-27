// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    graphView: 'Graph View',
    openFullscreen: 'Open fullscreen view',
    exitFullscreen: 'Exit fullscreen',
    closeFullscreen: 'Close fullscreen view',
  },
  'zh-CN': {
    graphView: '图谱视图',
    openFullscreen: '打开全屏视图',
    exitFullscreen: '退出全屏',
    closeFullscreen: '关闭全屏视图',
  },
} as const

export const fullscreenGraphWrapper_i18n_namespace = bundle(
  'ui.fullscreenGraphWrapper',
  messages,
)

declare global {
  interface I18nResources {
    'ui.fullscreenGraphWrapper': typeof messages.en
  }
}
