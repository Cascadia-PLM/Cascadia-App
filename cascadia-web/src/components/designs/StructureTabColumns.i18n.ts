// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    item: 'Item',
    qty: 'Qty',
    revision: 'Revision',
    state: 'State',
    option: 'Option',
    refDes: 'Ref Des',
    execution: 'Execution',
    crossDesignRef: 'Cross-design reference from {{design}}',
    fromDesign: 'From {{design}}',
    inWork: 'In work on ECO',
    fixed: 'fixed',
  },
  'zh-CN': {
    item: '对象',
    qty: '数量',
    revision: '修订',
    state: '状态',
    option: '选项',
    refDes: '元件位号',
    execution: '执行版本',
    crossDesignRef: '来自 {{design}} 的跨设计空间引用',
    fromDesign: '来自 {{design}}',
    inWork: '工程变更单进行中',
    fixed: '固定',
  },
} as const

export const structureTabColumns_i18n_namespace = bundle(
  'designs.structureColumns',
  messages,
)

declare global {
  interface I18nResources {
    'designs.structureColumns': typeof messages.en
  }
}
