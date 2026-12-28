// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { formatFileSize } from '@cascadia/commons/vault/format-file-size'
import type { Document } from '@cascadia/commons/items/types/document'
import { PropertiesPanel, Property, PropertyList } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

function formatDate(value: Document['createdAt']): string | undefined {
  return value ? new Date(value).toLocaleDateString() : undefined
}

/**
 * The document's standing facts, read at a glance beside the page content.
 * Shown while reading; the edit form replaces it while editing. The number
 * and the state are not repeated here: they are in the page header.
 */
export function DocumentPropertiesPanel({ document }: { document: Document }) {
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <PropertiesPanel>
      <PropertyList>
        <Property label={tc('revision')} mono>
          {document.revision}
        </Property>
        <Property label={tc('name')}>{document.name}</Property>
        <Property label={tc('fileName')}>{document.fileName}</Property>
        <Property label={tc('fileSize')}>
          {document.fileSize ? formatFileSize(document.fileSize) : undefined}
        </Property>
        <Property label={tc('mimeType')}>{document.mimeType}</Property>
        <Property label={tc('created')}>
          {formatDate(document.createdAt)}
        </Property>
        <Property label={tc('lastModified')}>
          {formatDate(document.modifiedAt)}
        </Property>
      </PropertyList>
    </PropertiesPanel>
  )
}
