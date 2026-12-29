// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    suspectLinks_one:
      '{{count}} trace link will be suspect after this release{{newly}}',
    suspectLinks_other:
      '{{count}} trace links will be suspect after this release{{newly}}',
    newlySuffix: ' ({{count}} newly)',
    revised: '{{itemNumber}} revised',
    andMore: 'and {{count}} more',
    releaseNote:
      'Releasing does not wait on them. Affirm each from its item page once the release has landed, or revise what changed.',
  },
  'zh-CN': {
    suspectLinks_one: '本次发布后将有 {{count}} 条追溯链接受影响{{newly}}',
    suspectLinks_other: '本次发布后将有 {{count}} 条追溯链接受影响{{newly}}',
    newlySuffix: '（新增 {{count}} 条）',
    revised: '{{itemNumber}} 已修订',
    andMore: '另有 {{count}} 条',
    releaseNote:
      '发布不会等待它们。发布完成后，请分别从各对象页面确认，或修订发生变更的内容。',
  },
} as const

export const traceImpactSummary_i18n_namespace = bundle(
  'components.lifecycles.traceImpactSummary',
  messages,
)

declare global {
  interface I18nResources {
    'components.lifecycles.traceImpactSummary': typeof messages.en
  }
}
