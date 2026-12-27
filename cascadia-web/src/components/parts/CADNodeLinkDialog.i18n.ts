// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    title: 'Link model part',
    description:
      '{{name}} in this assembly’s model. Choose the part it represents.',
    filterPlaceholder: 'Filter by part number or name',
    noChildren: 'This assembly has no BOM children to link to.',
    noMatch: 'No BOM child matches that filter.',
    current: 'current',
    notBomPart: 'Not a BOM part',
    notBomTitle: 'Record that this is not a BOM part, and stop matching it',
    resetAuto: 'Reset to automatic',
    resetAutoTitle: 'Forget this decision and match by name again',
  },
  'zh-CN': {
    title: '链接模型零件',
    description: '此装配模型中的 {{name}}。请选择它代表的零件。',
    filterPlaceholder: '按零件编号或名称筛选',
    noChildren: '此装配没有可链接的物料清单子项。',
    noMatch: '没有物料清单子项匹配该筛选条件。',
    current: '当前',
    notBomPart: '非物料清单零件',
    notBomTitle: '记录此对象不是物料清单零件，并停止匹配它',
    resetAuto: '重置为自动',
    resetAutoTitle: '忘记此决定并重新按名称匹配',
  },
} as const

export const cadNodeLinkDialog_i18n_namespace = bundle(
  'parts.cadNodeLinkDialog',
  messages,
)

declare global {
  interface I18nResources {
    'parts.cadNodeLinkDialog': typeof messages.en
  }
}
