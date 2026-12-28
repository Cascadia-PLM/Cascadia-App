// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadFailed: 'Failed to load diff',
    loadingDiff: 'Loading diff...',
    binaryDiffUnavailable: 'Binary file - line diff not available',
  },
  'zh-CN': {
    loadFailed: '加载差异失败',
    loadingDiff: '正在加载差异...',
    binaryDiffUnavailable: '二进制文件 - 无法显示行级差异',
  },
} as const

export const sourceDiffDialog_i18n_namespace = bundle(
  'software.sourceDiffDialog',
  messages,
)

declare global {
  interface I18nResources {
    'software.sourceDiffDialog': typeof messages.en
  }
}
