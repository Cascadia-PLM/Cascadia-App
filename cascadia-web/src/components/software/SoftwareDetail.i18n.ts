// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    firmware: 'Firmware',
    application: 'Application',
    library: 'Library',
    configuration: 'Configuration',
    fpga: 'FPGA',
    internal: 'Internal',
    external: 'External',
    internalOption: 'Internal (source lives in Cascadia)',
    externalOption: 'External (pinned repository ref)',
    repository: 'Repository',
    noRepositoryUrl: 'No repository URL recorded',
    externalSourceTitle: 'External source',
    externalSourceDescription:
      'Development takes place outside Cascadia. This repository pin is maintained manually; Cascadia does not fetch, mirror, or synchronize the repository.',
    pinnedReference: 'Pinned reference',
    pinnedReferenceLabel: 'Pinned Reference',
    commitSha: 'Commit SHA',
    repositoryUrl: 'Repository URL',
    pinnedReferencePlaceholder: 'e.g., v2.3.0, release/2.3, or a commit',
    commitShaPlaceholder: 'Optional full 40- or 64-character SHA',
    manualRefNotice:
      'The reference is stored manually. Cascadia does not currently verify it against the repository or keep it synchronized.',
    softwareType: 'Software Type',
    sourceMode: 'Source Mode',
    softwareInformation: 'Software Information',
    targetHardware: 'Target Hardware',
    toolchain: 'Toolchain',
    itemNumberPlaceholder: 'Auto-assigned (SW-...)',
    namePlaceholder: 'e.g., TDJ-25 Motor Firmware',
    versionPlaceholder: 'e.g., 2.3.0',
    targetHardwarePlaceholder: 'e.g., STM32F407, board rev C',
    toolchainPlaceholder: 'e.g., arm-none-eabi-gcc 13.2, CMake',
    descriptionPlaceholder:
      'What this software does, its scope, and constraints...',
    itemLabelSoftware: 'software item',
    createSoftwareItemTitle: 'Create Software Item',
    createSoftwareDescription:
      'The configuration item behind a firmware or software BOM line',
    createSoftware: 'Create Software',
    mainProtected:
      'This design has released items, so main is protected. Switch to an ECO or workspace branch to edit this item.',
    sourceReadOnlyHistorical: 'Historical versions are read-only.',
    sourceReadOnlyReleased:
      'Released source is read-only. Revise this item to edit it.',
    sourceReadOnlyBranchLocked:
      'This branch is locked while its change order is out for approval.',
    sourceSnapshot: 'Source snapshot',
    importedSeeSource: 'Imported (see Source tab)',
    noSourceImported: 'No source imported yet',
    draftLabel: 'Draft',
    uncommittedChanges: 'Uncommitted changes (see Source tab)',
    modifiedLabel: 'Modified',
  },
  'zh-CN': {
    firmware: '固件',
    application: '应用',
    library: '库',
    configuration: '配置',
    fpga: 'FPGA',
    internal: '内部',
    external: '外部',
    internalOption: '内部（源代码位于 Cascadia）',
    externalOption: '外部（固定的仓库引用）',
    repository: '仓库',
    noRepositoryUrl: '未记录仓库 URL',
    externalSourceTitle: '外部来源',
    externalSourceDescription:
      '开发在 Cascadia 之外进行。此仓库固定引用由人工维护；Cascadia 不会获取、镜像或同步该仓库。',
    pinnedReference: '固定引用',
    pinnedReferenceLabel: '固定引用',
    commitSha: '提交 SHA',
    repositoryUrl: '仓库 URL',
    pinnedReferencePlaceholder: '例如：v2.3.0、release/2.3 或提交 SHA',
    commitShaPlaceholder: '可选的完整 40 或 64 位 SHA',
    manualRefNotice:
      '该引用由人工存储。Cascadia 当前不会对照仓库验证它或保持同步。',
    softwareType: '软件类型',
    sourceMode: '来源模式',
    softwareInformation: '软件信息',
    targetHardware: '目标硬件',
    toolchain: '工具链',
    itemNumberPlaceholder: '自动分配（SW-...）',
    namePlaceholder: '例如：TDJ-25 电机固件',
    versionPlaceholder: '例如：2.3.0',
    targetHardwarePlaceholder: '例如：STM32F407、板卡修订 C',
    toolchainPlaceholder: '例如：arm-none-eabi-gcc 13.2、CMake',
    descriptionPlaceholder: '此软件的用途、范围与约束...',
    itemLabelSoftware: '软件对象',
    createSoftwareItemTitle: '创建软件对象',
    createSoftwareDescription: '固件或软件物料清单行背后的配置项',
    createSoftware: '创建软件',
    mainProtected:
      '此设计空间已有发布对象，因此 main 受保护。请切换到工程变更单或工作区分支来编辑此对象。',
    sourceReadOnlyHistorical: '历史版本为只读。',
    sourceReadOnlyReleased: '已发布的源文件为只读。请修订此对象后再编辑。',
    sourceReadOnlyBranchLocked: '此分支在其工程变更单等待审批期间已锁定。',
    sourceSnapshot: '源文件快照',
    importedSeeSource: '已导入（见“来源”标签页）',
    noSourceImported: '尚未导入源文件',
    draftLabel: '草稿',
    uncommittedChanges: '未提交的更改（见“来源”标签页）',
    modifiedLabel: '修改时间',
  },
} as const

export const softwareDetail_i18n_namespace = bundle(
  'software.softwareDetail',
  messages,
)

declare global {
  interface I18nResources {
    'software.softwareDetail': typeof messages.en
  }
}
