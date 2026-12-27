// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    version: 'Cascadia {{version}}',
    build: 'build {{tag}}',
    commit: 'commit {{sha}}',
    dirty: 'built from a tree with uncommitted changes',
  },
  'zh-CN': {
    version: 'Cascadia {{version}}',
    build: '构建 {{tag}}',
    commit: '提交 {{sha}}',
    dirty: '构建自包含未提交更改的工作树',
  },
} as const

export const buildStamp_i18n_namespace = bundle('layout.buildStamp', messages)

declare global {
  interface I18nResources {
    'layout.buildStamp': typeof messages.en
  }
}
