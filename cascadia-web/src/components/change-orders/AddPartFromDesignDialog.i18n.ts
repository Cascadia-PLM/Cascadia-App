// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    nothingToAdd: 'Nothing to add',
    nothingToAddDescription:
      'None of the selected items are in a state this change order can act on.',
    itemsAdded: 'Items Added',
    addedDescription_one: '{{count}} item added to the change order.',
    addedDescription_other: '{{count}} items added to the change order.',
    failedAddItemsChangeOrder: 'Failed to add items to the change order',
    partsImported: 'Parts Imported',
    importedDescription_one:
      '{{count}} part imported as a usage into the Library.',
    importedDescription_other:
      '{{count}} parts imported as a usage into the Library.',
    importFailed:
      'Failed to import parts — some may have been partially imported',
    allDesigns: 'All Designs',
    alreadyInEco: 'Already in ECO',
    searchByItemOrName: 'Search by item number or name...',
    allOnPage: 'All on page',
    selectedCount_one: '{{count}} selected',
    selectedCount_other: '{{count}} selected',
    noPartsMatchSearch: 'No parts match your search.',
    noPartsInDesign: 'No parts found in this design.',
    addPartsToDesign: 'Add Parts to {{design}}',
    addPartsFromDesign: 'Add Parts from {{design}}',
    reviewItems: 'Review {{count}} Items',
    descLibrary: 'Add existing library parts or import from other designs.',
    descSelect: 'Select parts to add as affected items in this change order.',
    descImportReview: 'Review the parts to be imported as usages.',
    descReview: 'Review the change actions for each item before adding them.',
    addFromLibrary: 'Add from Library',
    importFromDesigns: 'Import from Designs',
    searchByPartOrNameMin2:
      'Search by part number or name (min 2 characters)...',
    typeAtLeast2Across: 'Type at least 2 characters to search across designs.',
    noPartsFoundSearch: 'No parts found matching your search.',
    importingAsUsages: 'Importing as Usages',
    importingAsUsagesNotice:
      'These parts will be imported as usages into the Library design and registered as ECO affected items with action Add.',
    describeImportPlaceholder: 'Describe why these parts are being imported...',
    describeChangesPlaceholder: 'Describe the changes...',
    changeAction: 'Change Action',
    noActionAvailable: 'No action available',
    importButton_one: 'Import {{count}} Part',
    importButton_other: 'Import {{count}} Parts',
    addButton_one: 'Add {{count}} Item to Change Order',
    addButton_other: 'Add {{count}} Items to Change Order',
    reviewButton: 'Review ({{count}})',
  },
  'zh-CN': {
    nothingToAdd: '没有可添加的对象',
    nothingToAddDescription: '所选对象均不处于此工程变更单可操作的状态。',
    itemsAdded: '已添加对象',
    addedDescription_one: '已将 {{count}} 个对象添加到工程变更单。',
    addedDescription_other: '已将 {{count}} 个对象添加到工程变更单。',
    failedAddItemsChangeOrder: '向工程变更单添加对象失败',
    partsImported: '已导入零件',
    importedDescription_one: '{{count}} 个零件已作为用法导入到设计库。',
    importedDescription_other: '{{count}} 个零件已作为用法导入到设计库。',
    importFailed: '导入零件失败——部分零件可能已导入',
    allDesigns: '全部设计空间',
    alreadyInEco: '已在工程变更单中',
    searchByItemOrName: '按对象编号或名称搜索...',
    allOnPage: '当前页全选',
    selectedCount_one: '已选 {{count}} 项',
    selectedCount_other: '已选 {{count}} 项',
    noPartsMatchSearch: '没有零件符合搜索条件。',
    noPartsInDesign: '此设计空间中未找到零件。',
    addPartsToDesign: '向 {{design}} 添加零件',
    addPartsFromDesign: '从 {{design}} 添加零件',
    reviewItems: '审阅 {{count}} 个对象',
    descLibrary: '添加设计库中已有的零件或从其他设计空间导入。',
    descSelect: '选择要作为受影响对象添加到此工程变更单的零件。',
    descImportReview: '审阅要作为用法导入的零件。',
    descReview: '在添加对象之前，审阅每个对象的变更操作。',
    addFromLibrary: '从设计库添加',
    importFromDesigns: '从设计空间导入',
    searchByPartOrNameMin2: '按零件编号或名称搜索（至少 2 个字符）...',
    typeAtLeast2Across: '输入至少 2 个字符以跨设计空间搜索。',
    noPartsFoundSearch: '未找到符合搜索条件的零件。',
    importingAsUsages: '作为用法导入',
    importingAsUsagesNotice:
      '这些零件将作为用法导入到设计库中，并作为受影响对象登记到此工程变更单，操作为 Add。',
    describeImportPlaceholder: '描述导入这些零件的原因...',
    describeChangesPlaceholder: '描述变更...',
    changeAction: '变更操作',
    noActionAvailable: '无可用操作',
    importButton_one: '导入 {{count}} 个零件',
    importButton_other: '导入 {{count}} 个零件',
    addButton_one: '将 {{count}} 个对象添加到工程变更单',
    addButton_other: '将 {{count}} 个对象添加到工程变更单',
    reviewButton: '审阅（{{count}}）',
  },
} as const

export const addPartFromDesignDialog_i18n_namespace = bundle(
  'changeOrders.addPartFromDesignDialog',
  messages,
)

declare global {
  interface I18nResources {
    'changeOrders.addPartFromDesignDialog': typeof messages.en
  }
}
