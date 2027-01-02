// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { partDetailSidebar_i18n_namespace } from './PartDetailSidebar.i18n'
import type { Part } from '@cascadia/commons/items/types/part'
import type { VersionContext } from '@/hooks/useVersionContext'
import type { CADViewerState } from './useCADViewerState'
import {
  AttributesEditor,
  formatAttributeValue,
} from '@/components/items/AttributesEditor'
import { FileList, FileUploadZone } from '@/components/vault'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FieldList,
  ViewEditStatic,
} from '@/components/ui'
import { sortedAttributeEntries } from '@/utils/attribute-order'
import { common_i18n_namespace } from '@/i18n/common.i18n'

/**
 * The right-hand column of a part's Details tab: custom attributes, the file
 * vault, and the row's own metadata.
 *
 * Three cards that share only their position. They are here rather than in
 * PartDetail because none of them participates in the page's edit/save cycle
 * beyond the two props below — the attributes editor writes through, and the
 * rest is display.
 */
export function PartDetailSidebar({
  part,
  isCreateMode,
  isEditing,
  isSubmitting,
  canMutateFiles,
  attributes,
  onAttributesChange,
  context,
  mainBranchId,
  cadViewer,
  onUploaded,
  onUploadError,
}: {
  /** The version-resolved part being displayed. */
  part: Part
  isCreateMode: boolean
  isEditing: boolean
  isSubmitting: boolean
  /** Whether the current user holds the editable item checkout. */
  canMutateFiles: boolean
  attributes: Record<string, unknown>
  onAttributesChange: (attributes: Record<string, unknown>) => void
  context: VersionContext
  mainBranchId: string | undefined
  /** Uploads refresh the CAD list and bust the thumbnail cache. */
  cadViewer: CADViewerState
  onUploaded: () => void
  onUploadError: (error: unknown) => void
}) {
  const { t } = useTranslation(partDetailSidebar_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const branchId = context.type === 'branch' ? context.branchId : undefined

  return (
    <div className="space-y-4">
      {isEditing ? (
        <Card>
          <AttributesEditor
            value={attributes}
            onChange={onAttributesChange}
            disabled={isSubmitting}
            className="border-0 rounded-none"
          />
        </Card>
      ) : (
        <Card>
          <Collapsible
            defaultOpen={Object.keys(part.attributes ?? {}).length > 0}
          >
            <CardHeader className="pb-3">
              <CollapsibleTrigger className="hover:opacity-70">
                <CardTitle>{tc('customAttributes')}</CardTitle>
              </CollapsibleTrigger>
            </CardHeader>
            <CollapsibleContent>
              <CardContent className="pt-0">
                {Object.keys(part.attributes ?? {}).length > 0 ? (
                  <FieldList className="space-y-3">
                    {sortedAttributeEntries(part.attributes).map(
                      ([key, value]) => (
                        <div key={key} className="space-y-1">
                          <dt className="text-sm font-medium text-fg-muted">
                            {key}
                          </dt>
                          <dd className="text-sm text-fg bg-surface-muted px-3 py-1.5 rounded-md">
                            {formatAttributeValue(value) || '-'}
                          </dd>
                        </div>
                      ),
                    )}
                  </FieldList>
                ) : (
                  <p className="text-sm text-fg-muted">
                    {tc('noCustomAttributes')}
                  </p>
                )}
              </CardContent>
            </CollapsibleContent>
          </Collapsible>
        </Card>
      )}

      {!isCreateMode && part.id && (
        <Card>
          <CardHeader>
            <CardTitle>{tc('files')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <FileUploadZone
              itemId={part.id}
              branchId={branchId}
              readOnly={!canMutateFiles}
              optionModel={part.optionModel}
              makes={part.makes}
              onUploadComplete={onUploaded}
              onUploadError={onUploadError}
            />
            <FileList
              itemId={part.id}
              branchId={branchId}
              mainBranchId={mainBranchId}
              readOnly={!canMutateFiles}
              optionModel={part.optionModel}
              makes={part.makes}
              onViewCAD={cadViewer.showFile}
              onThumbnailChanged={cadViewer.bumpThumbnail}
            />
          </CardContent>
        </Card>
      )}

      <Collapsible defaultOpen={false}>
        <Card>
          <CardHeader>
            <CollapsibleTrigger className="hover:opacity-70">
              <CardTitle>{tc('metadata')}</CardTitle>
            </CollapsibleTrigger>
          </CardHeader>
          <CollapsibleContent>
            <CardContent>
              <FieldList className="space-y-3">
                <ViewEditStatic
                  label={tc('created')}
                  value={
                    part.createdAt
                      ? new Date(part.createdAt).toLocaleDateString()
                      : '-'
                  }
                />
                <ViewEditStatic
                  label={tc('lastModified')}
                  value={
                    part.modifiedAt
                      ? new Date(part.modifiedAt).toLocaleDateString()
                      : '-'
                  }
                />
                {!isCreateMode && (
                  <>
                    <ViewEditStatic
                      label={tc('masterId')}
                      value={part.masterId}
                      mono
                    />
                    <ViewEditStatic label={t('partId')} value={part.id} mono />
                  </>
                )}
              </FieldList>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>
    </div>
  )
}
