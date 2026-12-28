// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    headingRequiresDesign: 'Where do you want to import {{itemType}}?',
    headingSelectProgram: 'Select a program for the {{itemType}} (optional)',
    subheadingRequiresDesign:
      'Select the program and design to import {{itemType}} into',
    subheadingSelectProgram:
      'You can optionally associate imported {{itemType}} with a program',
    programHelpRequired: 'Select the program containing the design',
    programHelpOptional: 'Optional: Associate imported items with a program',
    selectProgramPlaceholder: 'Select a program...',
    designHelp: 'Select the design to import {{itemType}} into',
    selectProgramFirst: 'Select a program first',
    loadingDesigns: 'Loading designs...',
    selectDesignPlaceholder: 'Select a design...',
    branchHelpPostRelease:
      'This design has released items. Select a branch to import new {{itemType}}.',
    branchHelpPreRelease: '{{itemType}} will be imported to the main branch.',
    loadingBranches: 'Loading branches...',
    selectBranchPlaceholder: 'Select a branch...',
    importAsReleasedLabel: 'Import as existing formal releases',
    importAsReleasedHelp:
      'Each row must provide a revision matching the lifecycle (for example R4). Items are recorded as released directly on main; no placeholder ECOs are created.',
    statusExistingRelease: 'Existing release import',
    statusPostRelease: 'Post-Release Design',
    statusPreRelease: 'Pre-Release Design',
    statusExistingReleaseHelp:
      'Rows will become the current formal releases on main.',
    statusPostReleaseHelp:
      'New parts must be imported through a change-order or workspace branch.',
    statusPreReleaseHelp: 'Parts can be imported directly to this design.',
  },
  'zh-CN': {
    headingRequiresDesign: '你要把 {{itemType}} 导入到哪里？',
    headingSelectProgram: '为 {{itemType}} 选择项目（可选）',
    subheadingRequiresDesign: '选择要导入 {{itemType}} 的项目和设计空间',
    subheadingSelectProgram: '你可以选择将导入的 {{itemType}} 关联到一个项目',
    programHelpRequired: '选择包含该设计空间的项目',
    programHelpOptional: '可选：将导入的对象关联到一个项目',
    selectProgramPlaceholder: '选择一个项目...',
    designHelp: '选择要导入 {{itemType}} 的设计空间',
    selectProgramFirst: '请先选择项目',
    loadingDesigns: '正在加载设计空间...',
    selectDesignPlaceholder: '选择一个设计空间...',
    branchHelpPostRelease:
      '此设计空间已有发布对象。请选择分支以导入新的 {{itemType}}。',
    branchHelpPreRelease: '{{itemType}} 将导入到 main 分支。',
    loadingBranches: '正在加载分支...',
    selectBranchPlaceholder: '选择一个分支...',
    importAsReleasedLabel: '作为既有正式发布导入',
    importAsReleasedHelp:
      '每一行都必须提供与生命周期匹配的修订（例如 R4）。对象将直接记录为 main 上的已发布版本；不会创建占位工程变更单。',
    statusExistingRelease: '既有发布导入',
    statusPostRelease: '已发布后的设计空间',
    statusPreRelease: '预发布设计空间',
    statusExistingReleaseHelp: '这些行将成为 main 上当前的正式发布版本。',
    statusPostReleaseHelp: '新零件必须通过工程变更单或工作区分支导入。',
    statusPreReleaseHelp: '零件可以直接导入到此设计空间。',
  },
} as const

export const contextSelectStep_i18n_namespace = bundle(
  'import.contextSelectStep',
  messages,
)

declare global {
  interface I18nResources {
    'import.contextSelectStep': typeof messages.en
  }
}
