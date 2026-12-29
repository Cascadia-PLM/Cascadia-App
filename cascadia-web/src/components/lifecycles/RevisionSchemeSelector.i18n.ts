// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    revisionScheme: 'Revision Scheme',
    alpha: 'Alpha (A, B, C)',
    numeric: 'Numeric (1, 2, 3)',
    prefixedNumeric: 'Prefixed-Numeric',
    prefix: 'Prefix',
    prefixPlaceholder: 'e.g., X, P, REV',
    startAt: 'Start at',
    neverAdvances: 'never advances',
  },
  'zh-CN': {
    revisionScheme: '修订方案',
    alpha: '字母（A、B、C）',
    numeric: '数字（1、2、3）',
    prefixedNumeric: '带前缀数字',
    prefix: '前缀',
    prefixPlaceholder: '例如：X、P、REV',
    startAt: '起始值',
    neverAdvances: '永不递增',
  },
} as const

export const revisionSchemeSelector_i18n_namespace = bundle(
  'components.lifecycles.revisionSchemeSelector',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.revisionSchemeSelector': typeof messages.en
  }
}
