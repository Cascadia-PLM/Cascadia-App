// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { bundle } from '@/i18n/bundle'

const messages = {
  en: {
    downloadFailed: 'Download failed',
    deleteFile: 'Delete File',
    deleteConfirm: 'Are you sure you want to delete this file?',
    deleteFailed: 'Delete failed',
    checkoutFailed: 'Checkout failed',
    checkinFailed: 'Checkin failed',
    forceUnlockFile: 'Force Unlock File',
    forceUnlockDescription:
      'This will release the checkout lock held by another user. Any unsaved changes by that user will be lost.',
    forceUnlock: 'Force Unlock',
    forceUnlockFailed: 'Force unlock failed',
    updateThumbnailFailed: 'Failed to update thumbnail',
    updateCategoryFailed: 'Failed to update category',
    updateApplicabilityFailed: 'Failed to update file applicability',
    noFiles: 'No files attached to this item',
    primary: 'Primary',
    previewFile: 'Preview file',
    previewNamed: 'Preview {{fileName}}',
    searchFiles: 'Search files...',
    applicability: 'Applicability',
    conditional: 'Conditional',
    latest: '(latest)',
    available: 'Available',
    checkedOut: 'Checked Out',
    viewIn3d: 'View in 3D',
    removeAsThumbnail: 'Remove as thumbnail',
    useAsItemThumbnail: 'Use as item thumbnail',
    checkOut: 'Check Out',
    checkIn: 'Check In',
    forceUnlockAdmin: 'Force Unlock (Admin)',
    showFilesFor: 'Show files for',
    allFiles: 'All files',
    emptyNotAvailable: 'No files are available in this version',
    emptyUploadHint: 'Upload files to get started',
    badgeSpecification: 'Spec',
  },
  'zh-CN': {
    downloadFailed: '下载失败',
    deleteFile: '删除文件',
    deleteConfirm: '确定要删除此文件吗？',
    deleteFailed: '删除失败',
    checkoutFailed: '检出失败',
    checkinFailed: '检入失败',
    forceUnlockFile: '强制解锁文件',
    forceUnlockDescription:
      '此操作将释放由其他用户持有的检出锁定。该用户未保存的更改将丢失。',
    forceUnlock: '强制解锁',
    forceUnlockFailed: '强制解锁失败',
    updateThumbnailFailed: '更新缩略图失败',
    updateCategoryFailed: '更新类别失败',
    updateApplicabilityFailed: '更新文件适用性失败',
    noFiles: '此对象未附加文件',
    primary: '主模型',
    previewFile: '预览文件',
    previewNamed: '预览 {{fileName}}',
    searchFiles: '搜索文件...',
    applicability: '适用性',
    conditional: '有条件',
    latest: '(最新)',
    available: '可用',
    checkedOut: '已检出',
    viewIn3d: '在 3D 中查看',
    removeAsThumbnail: '取消缩略图',
    useAsItemThumbnail: '设为对象缩略图',
    checkOut: '检出',
    checkIn: '检入',
    forceUnlockAdmin: '强制解锁（管理员）',
    showFilesFor: '显示以下配置组合的文件',
    allFiles: '全部文件',
    emptyNotAvailable: '此版本中没有可用文件',
    emptyUploadHint: '上传文件以开始',
    badgeSpecification: '规范',
  },
} as const

export const fileList_i18n_namespace = bundle('vault.fileList', messages)

declare global {
  interface I18nResources {
    'vault.fileList': typeof messages.en
  }
}
