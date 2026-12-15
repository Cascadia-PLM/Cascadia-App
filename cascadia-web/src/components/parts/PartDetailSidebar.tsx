// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { CAD_BOM_ATTRIBUTE } from '@cascadia/commons/connectors/cad-bom'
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
  ViewEditStatic,
} from '@/components/ui'
import { sortedAttributeEntries } from '@/utils/attribute-order'

/**
 * Attribute keys that another surface owns and that must not appear in the
 * part's Custom Attributes list. `CAD_BOM` is the connector's local-part JSON:
 * the BOM tab reads it, and a hand edit here would corrupt the connector
 * payload before the next check-in overwrites it.
 */
const HIDDEN_ATTRIBUTE_KEYS = new Set([CAD_BOM_ATTRIBUTE])

/** The attributes as this page's editors see them, without hidden keys. */
function withoutHiddenAttributes(
  attributes: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const visible: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(attributes ?? {})) {
    if (!HIDDEN_ATTRIBUTE_KEYS.has(key)) visible[key] = value
  }
  return visible
}

/**
 * The map to save: the editor's edits plus the hidden keys, untouched.
 *
 * Every caller saves the whole attribute map, so dropping `CAD_BOM` here would
 * delete the connector's local-part list on the next save of any unrelated
 * field. A key the user adds that happens to be hidden is discarded, because
 * this surface is not allowed to write it.
 */
function withHiddenAttributes(
  edited: Record<string, unknown>,
  original: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...edited }
  for (const key of HIDDEN_ATTRIBUTE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(original, key)) {
      merged[key] = original[key]
    } else {
      delete merged[key]
    }
  }
  return merged
}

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
  const branchId = context.type === 'branch' ? context.branchId : undefined

  // The read-only list and the editor both get the filtered map; the hidden
  // keys are merged back on save by `withHiddenAttributes`.
  const readOnlyEntries = sortedAttributeEntries(
    withoutHiddenAttributes(part.attributes),
  )

  return (
    <div className="space-y-6">
      {isEditing ? (
        <Card>
          <AttributesEditor
            value={withoutHiddenAttributes(attributes)}
            onChange={(next) =>
              onAttributesChange(withHiddenAttributes(next, attributes))
            }
            disabled={isSubmitting}
            className="border-0 rounded-none"
          />
        </Card>
      ) : (
        <Card>
          <Collapsible defaultOpen={readOnlyEntries.length > 0}>
            <CardHeader className="pb-3">
              <CollapsibleTrigger className="hover:opacity-70">
                <CardTitle>Custom Attributes</CardTitle>
              </CollapsibleTrigger>
            </CardHeader>
            <CollapsibleContent>
              <CardContent className="pt-0">
                {readOnlyEntries.length > 0 ? (
                  <dl className="space-y-3">
                    {readOnlyEntries.map(([key, value]) => (
                      <div key={key} className="space-y-1">
                        <dt className="text-sm font-medium text-slate-500 dark:text-slate-400">
                          {key}
                        </dt>
                        <dd className="text-sm text-slate-900 dark:text-white bg-slate-100 dark:bg-slate-900 px-3 py-1.5 rounded-md">
                          {formatAttributeValue(value) || '-'}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    No custom attributes defined.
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
            <CardTitle>Files</CardTitle>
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
              <CardTitle>Metadata</CardTitle>
            </CollapsibleTrigger>
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="space-y-3">
              <ViewEditStatic
                label="Created"
                value={
                  part.createdAt
                    ? new Date(part.createdAt).toLocaleDateString()
                    : '-'
                }
              />
              <ViewEditStatic
                label="Last Modified"
                value={
                  part.modifiedAt
                    ? new Date(part.modifiedAt).toLocaleDateString()
                    : '-'
                }
              />
              {!isCreateMode && (
                <>
                  <ViewEditStatic
                    label="Master ID"
                    value={part.masterId}
                    mono
                  />
                  <ViewEditStatic label="Part ID" value={part.id} mono />
                </>
              )}
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>
    </div>
  )
}
