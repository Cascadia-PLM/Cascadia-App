// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    version: 'Version',
    pickVersion: 'Pick a version…',
    inWork: 'In work',
    revisions: 'Revisions',
    file: 'File',
    noModel: 'This version has no 3D model',
    pickVersionFirst: 'Pick a version first',
    onThisPart: 'On this part',
    onLinkedDocs: 'On linked CAD documents',
    opacity: 'Opacity',
    custom: 'Custom',
    colorForSide: 'Color for side {{side}}',
    side: 'Side {{side}}',
    hideSide: 'Hide side {{side}}',
    showSide: 'Show side {{side}}',
    sideOpacity: 'Side {{side}} opacity',
    compareVersions: 'Compare versions',
    swapSides: 'Swap sides A and B',
    closeComparison: 'Close comparison',
    loadingVersions: 'Loading versions…',
    noVersions: 'No version of this part has a 3D model to compare.',
    onlyOneVersion:
      'Only one version of this part has a 3D model, so both sides can only show it.',
    sameFile:
      'Both sides show the same file — pick a different version or model on one side.',
    branch: 'branch',
    workspace: 'workspace',
    inWorkQualifier: 'in work',
    revision: 'Revision {{revision}}',
    current: '{{revision}} — current',
    revState: '{{revision}} — {{state}}',
    no3dModel: ' — no 3D model',
  },
  'zh-CN': {
    version: '版本',
    pickVersion: '选择版本...',
    inWork: '进行中',
    revisions: '修订',
    file: '文件',
    noModel: '此版本没有 3D 模型',
    pickVersionFirst: '请先选择版本',
    onThisPart: '此零件上',
    onLinkedDocs: '关联的 CAD 文档上',
    opacity: '不透明度',
    custom: '自定义',
    colorForSide: '{{side}} 侧颜色',
    side: '{{side}} 侧',
    hideSide: '隐藏 {{side}} 侧',
    showSide: '显示 {{side}} 侧',
    sideOpacity: '{{side}} 侧不透明度',
    compareVersions: '比较版本',
    swapSides: '交换 A/B 两侧',
    closeComparison: '关闭比较',
    loadingVersions: '加载版本中...',
    noVersions: '此零件没有任何版本包含可比较的 3D 模型。',
    onlyOneVersion: '此零件只有一个版本有 3D 模型，因此两侧只能显示它。',
    sameFile: '两侧显示同一个文件 — 请在其中一侧选择其他版本或模型。',
    branch: '分支',
    workspace: '工作区',
    inWorkQualifier: '进行中',
    revision: '修订 {{revision}}',
    current: '{{revision}} — 当前',
    revState: '{{revision}} — {{state}}',
    no3dModel: ' — 无 3D 模型',
  },
} as const

export const cadComparePanel_i18n_namespace = bundle(
  'parts.cadComparePanel',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadComparePanel': typeof messages.en
  }
}
