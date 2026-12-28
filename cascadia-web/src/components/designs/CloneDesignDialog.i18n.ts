// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    cloneFailed: 'Clone failed',
    startFailed: 'Failed to start clone',
    title: 'Clone Design',
    description:
      'Create a copy of {{code}} with all its items and relationships.',
    designCode: 'Design Code',
    codePlaceholder: 'e.g., HULL-3',
    codeTitle: 'Uppercase letters, numbers, and hyphens only',
    codeHelp: 'Must be unique. Uppercase letters, numbers, and hyphens only.',
    namePlaceholder: 'e.g., Hull Assembly 3',
    descriptionLabel: 'Description (optional)',
    descriptionPlaceholder: 'Description of the cloned design...',
    suffixItemNumbers: 'Suffix item numbers with design code',
    starting: 'Starting...',
    cloneDesign: 'Clone Design',
    cloning: 'Cloning design...',
    pleaseWait: 'Please wait',
    complete: 'Clone Complete',
    createdWithCode: 'Created {{code}}',
    itemsCloned: 'Items cloned:',
    relationshipsCloned: 'Relationships cloned:',
    linksCreated: 'Traceability links created:',
    fileReferences: 'File references:',
    goToNewDesign: 'Go to New Design',
    failed: 'Clone Failed',
  },
  'zh-CN': {
    cloneFailed: '克隆失败',
    startFailed: '启动克隆失败',
    title: '克隆设计空间',
    description: '创建 {{code}} 的副本，包含其所有对象和关系。',
    designCode: '设计空间编码',
    codePlaceholder: '例如：ROBOT-3',
    codeTitle: '仅限大写字母、数字和连字符',
    codeHelp: '必须唯一。仅限大写字母、数字和连字符。',
    namePlaceholder: '例如：机械臂装配 3',
    descriptionLabel: '描述（可选）',
    descriptionPlaceholder: '填充克隆后设计空间的描述...',
    suffixItemNumbers: '在对象编号后附加设计空间编码',
    starting: '正在启动...',
    cloneDesign: '克隆设计空间',
    cloning: '正在克隆设计空间...',
    pleaseWait: '请稍候',
    complete: '克隆完成',
    createdWithCode: '已创建 {{code}}',
    itemsCloned: '克隆对象数：',
    relationshipsCloned: '克隆关系数：',
    linksCreated: '创建的追溯链接数：',
    fileReferences: '文件引用数：',
    goToNewDesign: '前往新设计空间',
    failed: '克隆失败',
  },
} as const

export const cloneDesignDialog_i18n_namespace = bundle(
  'designs.cloneDesignDialog',
  messages,
)

declare global {
  interface I18nResources {
    'designs.cloneDesignDialog': typeof messages.en
  }
}
