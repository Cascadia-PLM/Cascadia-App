// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    designation: 'Designation',
    findNumber: 'Find Number',
    referenceDesignator: 'Reference Designator',
    targetExecution: 'Target Execution',
    external: 'External',
    inEco: 'In ECO',
    changeAction: 'Change Action',
    currentRevision: 'Current Revision',
    currentState: 'Current State',
    targetRevision: 'Target Revision',
    targetState: 'Target State',
  },
  'zh-CN': {
    designation: '代号',
    findNumber: '查找编号',
    referenceDesignator: '参考标号',
    targetExecution: '目标配置组合',
    external: '外部',
    inEco: '在工程变更单中',
    changeAction: '变更操作',
    currentRevision: '当前修订',
    currentState: '当前状态',
    targetRevision: '目标修订',
    targetState: '目标状态',
  },
} as const

export const exportBomTree_i18n_namespace = bundle(
  'bom.exportBomTree',
  messages,
)

declare global {
  interface I18nResources {
    'bom.exportBomTree': typeof messages.en
  }
}
