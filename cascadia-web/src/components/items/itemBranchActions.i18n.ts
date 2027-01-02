// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    thisItemOfType: 'this {{item}}',
    thisBranch: 'this branch',
    removeEcoTitle: 'Remove {{item}} from ECO',
    removeEcoDescription:
      'Remove {{item}} from {{branch}}? Its unreleased changes and checkout on this ECO will be discarded.',
    ecoExistsOnly:
      'This {{item}} exists only on this ECO; there is no version on main to preserve.',
    ecoMainKept: 'The {{item}} on main will not be deleted.',
    ecoDiscard:
      "Confirm that you want to discard this ECO's version of the {{item}}.",
    deleteBranchTitle: 'Delete {{item}} on Branch',
    deleteBranchDescription: 'Delete {{item}} on {{branch}}?',
    branchExistsOnly:
      'This {{item}} exists only on this branch; there is no version on main to preserve.',
    branchMainKept:
      'The {{item}} on main will not be deleted until the branch is formally applied.',
    branchDiscard:
      'The selected branch version of the {{item}} will be discarded.',
    deleteItemTitle: 'Delete {{item}}',
    deleteItemDescription:
      'Are you sure you want to delete {{item}}? This action cannot be undone.',
  },
  'zh-CN': {
    thisItemOfType: '此{{item}}',
    thisBranch: '此分支',
    removeEcoTitle: '从工程变更单移除{{item}}',
    removeEcoDescription:
      '要从 {{branch}} 中移除{{item}}吗？其未发布的更改和在此工程变更单上的检出将被丢弃。',
    ecoExistsOnly:
      '此{{item}}仅存在于此工程变更单上；main 上没有可保留的版本。',
    ecoMainKept: 'main 上的{{item}}不会被删除。',
    ecoDiscard: '确认要丢弃此工程变更单上的{{item}}版本。',
    deleteBranchTitle: '在分支上删除{{item}}',
    deleteBranchDescription: '要在 {{branch}} 中删除{{item}}吗？',
    branchExistsOnly: '此{{item}}仅存在于此分支上；main 上没有可保留的版本。',
    branchMainKept: 'main 上的{{item}}在分支正式应用之前不会被删除。',
    branchDiscard: '所选分支上的{{item}}版本将被丢弃。',
    deleteItemTitle: '删除{{item}}',
    deleteItemDescription: '确定要删除{{item}}吗？此操作无法撤销。',
  },
} as const

export const itemBranchActions_i18n_namespace = bundle(
  'items.itemBranchActions',
  messages,
)

declare global {
  interface I18nResources {
    'items.itemBranchActions': typeof messages.en
  }
}
