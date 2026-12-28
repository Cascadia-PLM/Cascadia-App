// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    loadingVersions: 'Loading versions...',
    versionsLoadFailed: 'Could not load the other versions of this item.',
    noOtherVersions: 'No other versions of this item to compare against.',
    currentSuffix: ' · current',
    failedToSaveDraft: 'Failed to save draft',
    changesCommitted: 'Changes committed',
    failedToCommit: 'Failed to commit',
    failedToDiscardDraft: 'Failed to discard draft',
    discardDraft: 'Discard draft',
    discardDraftDescription:
      'Throw away all uncommitted changes and return to the last committed tree?',
    keepEditing: 'Keep editing',
    failedToCreateFile: 'Failed to create file',
    failedToRenameFile: 'Failed to rename file',
    failedToDeleteFile: 'Failed to delete file',
    deleteFile: 'Delete file',
    deleteFileDescription: 'Delete {{path}} from the draft tree?',
    importFailed: 'Import failed',
    sourceImported: 'Source imported',
    failedToImportSource: 'Failed to import source',
    importedFile: 'Imported {{name}}',
    importedFiles_one: 'Imported {{count}} file',
    importedFiles_other: 'Imported {{count}} files',
    saveDraftCount: 'Save draft ({{count}})',
    draftSaved: 'Draft saved',
    loadingSourceTree: 'Loading source tree...',
    sourceTreeLoadFailed: 'Could not load the source tree for this item.',
    noSourceTreeImport:
      'No source tree yet. Import a zip archive or individual files to get started.',
    noSourceTree: 'No source tree yet.',
    draftUncommitted: 'Draft — uncommitted changes',
    selectFileView: 'Select a file to view its contents',
    selectFileEdit: 'Select a file to view or edit its contents',
    loadingFile: 'Loading file...',
    fileLoadFailed: 'Could not load this file.',
    binaryPreviewUnavailable: 'Binary file ({{size}}) - preview not available',
    commitSourceChanges: 'Commit source changes',
    commitMessagePlaceholder: 'Describe the change (required)...',
    committing: 'Committing...',
    renameFileTitle: 'Rename {{path}}',
    compareFailed: 'Could not compare against Rev {{revision}}.',
    computingDiff: 'Computing diff...',
    noSourceDifferences:
      'No source differences between Rev {{revision}} and this version.',
  },
  'zh-CN': {
    loadingVersions: '正在加载版本...',
    versionsLoadFailed: '无法加载此对象的其他版本。',
    noOtherVersions: '没有可与此对象比较的其他版本。',
    currentSuffix: ' · 当前',
    failedToSaveDraft: '保存草稿失败',
    changesCommitted: '更改已提交',
    failedToCommit: '提交失败',
    failedToDiscardDraft: '丢弃草稿失败',
    discardDraft: '丢弃草稿',
    discardDraftDescription: '丢弃所有未提交的更改并返回到上次提交的树？',
    keepEditing: '继续编辑',
    failedToCreateFile: '创建文件失败',
    failedToRenameFile: '重命名文件失败',
    failedToDeleteFile: '删除文件失败',
    deleteFile: '删除文件',
    deleteFileDescription: '从草稿树中删除 {{path}}？',
    importFailed: '导入失败',
    sourceImported: '源文件已导入',
    failedToImportSource: '导入源文件失败',
    importedFile: '已导入 {{name}}',
    importedFiles_one: '已导入 {{count}} 个文件',
    importedFiles_other: '已导入 {{count}} 个文件',
    saveDraftCount: '保存草稿（{{count}}）',
    draftSaved: '草稿已保存',
    loadingSourceTree: '正在加载源文件树...',
    sourceTreeLoadFailed: '无法加载此对象的源文件树。',
    noSourceTreeImport: '尚无源文件树。导入 zip 压缩包或单个文件以开始。',
    noSourceTree: '尚无源文件树。',
    draftUncommitted: '草稿 — 未提交的更改',
    selectFileView: '选择文件以查看其内容',
    selectFileEdit: '选择文件以查看或编辑其内容',
    loadingFile: '正在加载文件...',
    fileLoadFailed: '无法加载此文件。',
    binaryPreviewUnavailable: '二进制文件（{{size}}）- 无法预览',
    commitSourceChanges: '提交源文件更改',
    commitMessagePlaceholder: '描述更改（必填）...',
    committing: '正在提交...',
    renameFileTitle: '重命名 {{path}}',
    compareFailed: '无法与修订 {{revision}} 比较。',
    computingDiff: '正在计算差异...',
    noSourceDifferences: '修订 {{revision}} 与此版本之间没有源文件差异。',
  },
} as const

export const sourceViewer_i18n_namespace = bundle(
  'software.sourceViewer',
  messages,
)

declare global {
  interface I18nResources {
    'software.sourceViewer': typeof messages.en
  }
}
