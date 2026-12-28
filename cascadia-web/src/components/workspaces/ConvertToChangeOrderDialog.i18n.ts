// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    validationError: 'Validation Error',
    titleRequired: 'A title is required',
    dialogTitle: 'Convert to Engineering Change Order',
    dialogDescription_one:
      'Create a new change order from workspace {{workspaceName}}. This will move {{count}} item to formal change control.',
    dialogDescription_other:
      'Create a new change order from workspace {{workspaceName}}. This will move {{count}} items to formal change control.',
    titleLabel: 'Title *',
    titlePlaceholder: 'e.g., Update power supply design',
    descriptionPlaceholder:
      'Describe the changes included in this change order...',
    ecoOption: 'ECO - Engineering Change Order',
    ecnOption: 'ECN - Engineering Change Notice',
    mcoOption: 'MCO - Manufacturing Change Order',
    deviation: 'Deviation',
    deleteWorkspace: 'Delete workspace after conversion',
    convertToChangeOrder: 'Convert to Change Order',
    convertedTitle: 'Workspace converted to a change order',
    convertedDescription_one: 'Created {{ecoNumber}} with {{count}} item',
    convertedDescription_other: 'Created {{ecoNumber}} with {{count}} items',
    convertedDescriptionSkipped_one:
      'Created {{ecoNumber}} with {{count}} item ({{skipped}} skipped)',
    convertedDescriptionSkipped_other:
      'Created {{ecoNumber}} with {{count}} items ({{skipped}} skipped)',
    convertFailed: 'Failed to convert the workspace to a change order',
  },
  'zh-CN': {
    validationError: '验证错误',
    titleRequired: '标题为必填项',
    dialogTitle: '转换为工程变更单',
    dialogDescription_one:
      '从工作区 {{workspaceName}} 创建新的工程变更单。这会将 {{count}} 个对象移入正式变更控制。',
    dialogDescription_other:
      '从工作区 {{workspaceName}} 创建新的工程变更单。这会将 {{count}} 个对象移入正式变更控制。',
    titleLabel: '标题 *',
    titlePlaceholder: '例如：更新电源设计',
    descriptionPlaceholder: '描述此工程变更单包含的变更...',
    ecoOption: 'ECO - 工程变更单',
    ecnOption: 'ECN - 工程变更通知',
    mcoOption: 'MCO - 制造变更单',
    deviation: '偏差',
    deleteWorkspace: '转换后删除工作区',
    convertToChangeOrder: '转换为工程变更单',
    convertedTitle: '工作区已转换为工程变更单',
    convertedDescription_one: '已创建 {{ecoNumber}}，包含 {{count}} 个对象',
    convertedDescription_other: '已创建 {{ecoNumber}}，包含 {{count}} 个对象',
    convertedDescriptionSkipped_one:
      '已创建 {{ecoNumber}}，包含 {{count}} 个对象（跳过 {{skipped}} 个）',
    convertedDescriptionSkipped_other:
      '已创建 {{ecoNumber}}，包含 {{count}} 个对象（跳过 {{skipped}} 个）',
    convertFailed: '将工作区转换为工程变更单失败',
  },
} as const

export const convertToChangeOrderDialog_i18n_namespace = bundle(
  'workspaces.convertToChangeOrderDialog',
  messages,
)

declare global {
  interface I18nResources {
    'workspaces.convertToChangeOrderDialog': typeof messages.en
  }
}
