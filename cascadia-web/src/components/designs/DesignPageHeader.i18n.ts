// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    main: 'Main',
    branch: 'Branch',
    tag: 'Tag',
    commit: 'Commit {{id}}',
    backToDesigns: 'Back to designs',
    configurationTitle:
      'The configuration this Manufacturing design was resolved with',
    configuration: 'Configuration',
    clone: 'Clone',
    archive: 'Archive',
    notAvailableHistorical: 'Not available while viewing a past version.',
  },
  'zh-CN': {
    main: 'main',
    branch: '分支',
    tag: '标签',
    commit: '提交 {{id}}',
    backToDesigns: '返回设计空间列表',
    configurationTitle: '此制造设计空间解析时使用的配置',
    configuration: '配置',
    clone: '克隆',
    archive: '归档',
    notAvailableHistorical: '查看历史版本时不可用。',
  },
} as const

export const designPageHeader_i18n_namespace = bundle(
  'designs.pageHeader',
  messages,
)

declare global {
  interface I18nResources {
    'designs.pageHeader': typeof messages.en
  }
}
