// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    preReleasePhase: 'Pre-Release Phase',
    draftItems_one: '{{count}} Draft Item',
    draftItems_other: '{{count}} Draft Items',
    description:
      'This design is in the initial development phase. You can create and edit items directly on the main branch. When your items are ready, create an ECO to release them with revision letters and enable change control.',
    totalItems: '{{count}} total items',
    readyForRelease: '{{count}} ready for release',
    createInitialReleaseEco: 'Create Initial Release ECO',
    stepsTitle: 'Initial Release Steps:',
    stepCreateEco:
      'Create a new Change Order (ECO) with type "Initial Release"',
    stepAddItems: 'Add all draft items to the affected items list',
    stepSubmit: 'Submit for approval and release',
    stepReceiveRevisions:
      'Items will receive revision letters (A, B, C...) and change control will activate',
  },
  'zh-CN': {
    preReleasePhase: '预发布阶段',
    draftItems_one: '{{count}} 个草稿对象',
    draftItems_other: '{{count}} 个草稿对象',
    description:
      '此设计空间处于初始开发阶段。你可以直接在 main 分支创建和编辑对象。当对象准备就绪时，创建一个工程变更单以发布它们、分配修订字母并启用变更控制。',
    totalItems: '共 {{count}} 个对象',
    readyForRelease: '{{count}} 个可发布',
    createInitialReleaseEco: '创建初始发布工程变更单',
    stepsTitle: '初始发布步骤：',
    stepCreateEco: '创建类型为“初始发布”的新工程变更单（ECO）',
    stepAddItems: '将所有草稿对象添加到受影响对象列表',
    stepSubmit: '提交审批并发布',
    stepReceiveRevisions: '对象将获得修订字母（A、B、C...），变更控制将启用',
  },
} as const

export const initialReleaseHelper_i18n_namespace = bundle(
  'versioning.initialReleaseHelper',
  messages,
)

declare global {
  interface I18nResources {
    'versioning.initialReleaseHelper': typeof messages.en
  }
}
