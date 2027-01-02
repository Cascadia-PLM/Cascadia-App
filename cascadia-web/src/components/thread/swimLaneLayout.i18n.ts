// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    consumes: 'consumes',
    consumesQty: 'consumes ×{{quantity}}',
    produces: 'produces',
    instanceOf: 'instance of',
    builds: 'builds',
    evidences: 'evidences',
    source: 'source',
  },
  'zh-CN': {
    consumes: '消耗',
    consumesQty: '消耗 ×{{quantity}}',
    produces: '产出',
    instanceOf: '实例',
    builds: '构建',
    evidences: '佐证',
    source: '来源',
  },
} as const

export const swimLaneLayout_i18n_namespace = bundle(
  'thread.swimLaneLayout',
  messages,
)

declare global {
  interface I18nResources {
    'thread.swimLaneLayout': typeof messages.en
  }
}
