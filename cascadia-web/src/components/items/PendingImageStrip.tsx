// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Image as ImageIcon, X } from 'lucide-react'
import { pendingImageStrip_i18n_namespace } from './PendingImageStrip.i18n'
import { Badge, Button } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'

interface PendingImageStripProps {
  files: Array<File>
  onRemove: (index: number) => void
}

/**
 * The images dropped onto a create form, waiting for the item to exist so
 * they can be attached to it. Rendered in create mode only; the first one
 * becomes the item's thumbnail.
 */
export function PendingImageStrip({ files, onRemove }: PendingImageStripProps) {
  const { t } = useTranslation(pendingImageStrip_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const previews = useObjectUrls(files)
  if (files.length === 0) return null

  return (
    <div
      data-testid="pending-images"
      className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border-strong bg-surface-muted p-3"
    >
      <div className="flex items-center gap-2 text-sm text-fg-secondary">
        <ImageIcon className="h-4 w-4" />
        <span>{t('attachedNotice')}</span>
      </div>
      <ul className="flex flex-wrap gap-2">
        {files.map((file, index) => (
          <li
            key={`${index}-${file.name}-${file.size}`}
            className="flex items-center gap-2 rounded-md border border-border bg-surface px-2 py-1"
          >
            {previews[index] && (
              <img
                src={previews[index]}
                alt=""
                className="h-8 w-8 rounded object-cover"
              />
            )}
            <span className="max-w-48 truncate text-xs text-fg-secondary">
              {file.name}
            </span>
            {index === 0 && (
              <Badge variant="outline" className="text-[10px]">
                {tc('thumbnail')}
              </Badge>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6"
              aria-label={tc('removeItem', { item: file.name })}
              onClick={() => onRemove(index)}
            >
              <X className="h-3 w-3" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Object URLs for a list of files, revoked when the list changes or unmounts. */
function useObjectUrls(files: Array<File>): Array<string> {
  const [urls, setUrls] = useState<Array<string>>([])
  useEffect(() => {
    const next = files.map((file) => URL.createObjectURL(file))
    setUrls(next)
    return () => {
      for (const url of next) URL.revokeObjectURL(url)
    }
  }, [files])
  return urls
}
