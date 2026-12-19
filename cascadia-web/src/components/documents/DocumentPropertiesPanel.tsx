// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { formatFileSize } from '@cascadia/commons/vault/format-file-size'
import type { Document } from '@cascadia/commons/items/types/document'
import { PropertiesPanel, Property, PropertyList } from '@/components/ui'

function formatDate(value: Document['createdAt']): string | undefined {
  return value ? new Date(value).toLocaleDateString() : undefined
}

/**
 * The document's standing facts, read at a glance beside the page content.
 * Shown while reading; the edit form replaces it while editing. The number
 * and the state are not repeated here: they are in the page header.
 */
export function DocumentPropertiesPanel({ document }: { document: Document }) {
  return (
    <PropertiesPanel>
      <PropertyList>
        <Property label="Revision" mono>
          {document.revision}
        </Property>
        <Property label="Name">{document.name}</Property>
        <Property label="File name">{document.fileName}</Property>
        <Property label="File size">
          {document.fileSize ? formatFileSize(document.fileSize) : undefined}
        </Property>
        <Property label="MIME type">{document.mimeType}</Property>
        <Property label="Created">{formatDate(document.createdAt)}</Property>
        <Property label="Last modified">
          {formatDate(document.modifiedAt)}
        </Property>
      </PropertyList>
    </PropertiesPanel>
  )
}
