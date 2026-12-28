// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    newLink: 'New link',
    removedLink: 'Removed link',
    changedLink: 'Changed link',
  },
  'zh-CN': {
    newLink: '新增链接',
    removedLink: '移除链接',
    changedLink: '变更链接',
  },
} as const

export const diffLegend_i18n_namespace = bundle('thread.diffLegend', messages)

declare global {
  interface I18nResources {
    'thread.diffLegend': typeof messages.en
  }
}
