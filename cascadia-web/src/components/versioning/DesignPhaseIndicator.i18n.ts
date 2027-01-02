// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    preRelease: 'Pre-Release',
    changeControl: 'Change Control',
    preReleaseTooltip_one:
      'Pre-Release Phase: Create and edit items directly on main branch. {{count}} draft item ready for release.',
    preReleaseTooltip_other:
      'Pre-Release Phase: Create and edit items directly on main branch. {{count}} draft items ready for release.',
    changeControlReleasedTooltip_one:
      'Change Control Active: Released items, and everything in the structure beneath them, change only through change-order branches. Other drafts stay editable on main. {{count}} item released.',
    changeControlReleasedTooltip_other:
      'Change Control Active: Released items, and everything in the structure beneath them, change only through change-order branches. Other drafts stay editable on main. {{count}} items released.',
    changeControlMainTooltip_one:
      'Change Control Active: Main branch is protected. Use change-order branches to make changes. {{count}} item released.',
    changeControlMainTooltip_other:
      'Change Control Active: Main branch is protected. Use change-order branches to make changes. {{count}} items released.',
    details: '{{draft}} draft, {{released}} released',
  },
  'zh-CN': {
    preRelease: '预发布',
    changeControl: '变更控制',
    preReleaseTooltip_one:
      '预发布阶段：可直接在 main 分支创建和编辑对象。{{count}} 个草稿对象可发布。',
    preReleaseTooltip_other:
      '预发布阶段：可直接在 main 分支创建和编辑对象。{{count}} 个草稿对象可发布。',
    changeControlReleasedTooltip_one:
      '变更控制已启用：已发布对象及其结构下的所有内容只能通过工程变更单分支更改。其他草稿仍可在 main 上编辑。{{count}} 个对象已发布。',
    changeControlReleasedTooltip_other:
      '变更控制已启用：已发布对象及其结构下的所有内容只能通过工程变更单分支更改。其他草稿仍可在 main 上编辑。{{count}} 个对象已发布。',
    changeControlMainTooltip_one:
      '变更控制已启用：main 分支受保护。请使用工程变更单分支进行更改。{{count}} 个对象已发布。',
    changeControlMainTooltip_other:
      '变更控制已启用：main 分支受保护。请使用工程变更单分支进行更改。{{count}} 个对象已发布。',
    details: '{{draft}} 个草稿，{{released}} 个已发布',
  },
} as const

export const designPhaseIndicator_i18n_namespace = bundle(
  'versioning.designPhaseIndicator',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.designPhaseIndicator': typeof messages.en
  }
}
