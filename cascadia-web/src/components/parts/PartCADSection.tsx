// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'

import { Eye, EyeOff, GitCompare } from 'lucide-react'
import { partCADSection_i18n_namespace } from './PartCADSection.i18n'
import type { CADCompareState } from './useCADCompareState'
import type { CADSelectionState } from './useCADSelectionState'
import type { CADViewerState } from './useCADViewerState'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import { CADComparePanel } from '@/components/parts/CADComparePanel'
import { CADFileSelect } from '@/components/parts/CADFileSelect'
import { CADViewerSurface } from '@/components/parts/CADViewerSurface'
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui'

/**
 * The 3D model card on a part's detail page, plus the collapsed prompt that
 * takes its place when the viewer is hidden.
 *
 * Rendering only: both pieces of state it reads — the viewer's and the
 * comparison's — are owned by hooks a level up, because the page's file
 * uploader and thumbnail need the same viewer state and the comparison needs
 * the viewer's selected file to seed itself.
 */
export function PartCADSection({
  viewer,
  compare,
  selection,
  onError,
}: {
  viewer: CADViewerState
  compare: CADCompareState
  selection: CADSelectionState
  onError: (error: unknown, options: { title: string }) => void
}) {
  const { t } = useTranslation(partCADSection_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const { selectedFile } = viewer
  const files = viewer.files

  if (!selectedFile || !viewer.showViewer) return null

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>{t('model3d')}</CardTitle>
            <CardDescription>
              {compare.isOpen ? (
                t('comparingHint')
              ) : (
                <>
                  {selection.selectable
                    ? t('selectable', { count: selection.nodes.length })
                    : t('interactive')}{' '}
                  • {selectedFile.fileName}
                  {selectedFile.source === 'cad_doc' &&
                    selectedFile.sourceItemNumber &&
                    t('fromSource', { number: selectedFile.sourceItemNumber })}
                </>
              )}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {files.length > 1 && !compare.isOpen && (
              <CADFileSelect
                files={files}
                selectedId={selectedFile.id}
                onSelect={viewer.selectFile}
              />
            )}
            <Button
              variant={compare.isOpen ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => {
                if (compare.isOpen) compare.close()
                else compare.open()
              }}
              title={t('compareTitle')}
            >
              <GitCompare className="h-4 w-4 mr-2" />
              {tc('compare')}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => viewer.setShowViewer(false)}
              title={t('hideViewerTitle')}
            >
              <EyeOff className="h-4 w-4 mr-2" />
              {t('hideViewer')}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="p-0">
        <CADViewerSurface
          viewer={viewer}
          file={selectedFile}
          comparison={compare.comparison}
          selection={selection}
          onError={onError}
        >
          {compare.isOpen && (
            <CADComparePanel
              versions={compare.versions}
              isLoading={compare.isLoading}
              a={compare.a}
              b={compare.b}
              onChange={compare.onChange}
              onSwap={compare.onSwap}
              onClose={compare.close}
            />
          )}
        </CADViewerSurface>
      </CardContent>
    </Card>
  )
}

/**
 * The card that replaces the viewer once it is hidden, so a part with models
 * never looks like a part without them.
 */
export function PartCADHiddenPrompt({ viewer }: { viewer: CADViewerState }) {
  const { t } = useTranslation(partCADSection_i18n_namespace)
  const { files } = viewer
  if (files.length === 0 || viewer.showViewer) return null

  return (
    <Card>
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium text-fg">{t('modelAvailable')}</p>
            <p className="text-sm text-fg-secondary">
              {t('files', { count: files.length })}
              {files.some((f) => f.source === 'cad_doc')
                ? t('includesRelated')
                : ''}
            </p>
          </div>
          <Button
            variant="default"
            onClick={() => viewer.setShowViewer(true)}
            title={t('showViewerTitle')}
          >
            <Eye className="h-4 w-4 mr-2" />
            {t('showViewer')}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
