// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC
import { useTranslation } from 'react-i18next'


import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Star, Trash2 } from 'lucide-react'
import { partAmlSection_i18n_namespace } from './PartAmlSection.i18n'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@/components/ui'
import { useInvalidateResources } from '@/query'
import { partAmlQuery } from '@/query/options/manufacturer-parts'
import { apiFetch } from '@/api/client'
import { useErrorHandler } from '@/hooks/useErrorHandler'

type QualificationStatus = 'proposed' | 'approved' | 'obsolete'

interface AmlSource {
  id: string
  partMasterId: string
  manufacturerPartId: string
  qualificationStatus: QualificationStatus
  isPreferred: boolean
  notes?: string | null
  manufacturerPart: {
    id: string
    manufacturer: string
    mpn: string
    description?: string | null
    datasheetUrl?: string | null
    supplierLinks?: Array<{
      supplier: string
      sku?: string
      url?: string
      price?: number
      leadTimeDays?: number
    }> | null
  }
}

interface PartAmlSectionProps {
  /** items.masterId of the part — the AML binds to the lineage, not a version */
  partMasterId: string
  /** Hide mutating controls (e.g., viewer roles) */
  readOnly?: boolean
  /** Require a supplier link for the added AML source. */
  requireSupplier?: boolean
}

const STATUS_BADGE_VARIANT: Record<QualificationStatus, string> = {
  approved: 'bg-success-soft text-success-fg',
  proposed: 'bg-warning-soft text-warning-fg',
  obsolete: 'bg-surface-strong text-fg-secondary',
}

/**
 * Approved Manufacturer List section on the part detail page.
 * Sourcing master data: which manufacturers' products satisfy this part.
 */
export function PartAmlSection({
  partMasterId,
  readOnly = false,
  requireSupplier = false,
}: PartAmlSectionProps) {
  const { t } = useTranslation(partAmlSection_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const invalidate = useInvalidateResources()
  const { handleError, showSuccess } = useErrorHandler()
  const [addOpen, setAddOpen] = useState(false)
  const [manufacturer, setManufacturer] = useState('')
  const [supplier, setSupplier] = useState('')
  const [mpn, setMpn] = useState('')
  const [description, setDescription] = useState('')
  const [datasheetUrl, setDatasheetUrl] = useState('')
  const [saving, setSaving] = useState(false)

  const { data, isLoading } = useQuery(partAmlQuery<AmlSource>(partMasterId))

  const sources = data ?? []

  const resetForm = () => {
    setManufacturer('')
    setSupplier('')
    setMpn('')
    setDescription('')
    setDatasheetUrl('')
  }

  const handleAdd = async () => {
    if (!manufacturer.trim() || !mpn.trim()) {
      handleError(new Error(t('manufacturerMpnRequired')))
      return
    }
    if (requireSupplier && !supplier.trim()) {
      handleError(new Error(t('supplierRequired')))
      return
    }
    setSaving(true)
    try {
      await apiFetch(`/api/v1/manufacturer-parts/part/${partMasterId}`, {
        method: 'POST',
        body: JSON.stringify({
          manufacturerPart: {
            manufacturer: manufacturer.trim(),
            mpn: mpn.trim(),
            description: description.trim() || undefined,
            datasheetUrl: datasheetUrl.trim() || undefined,
            supplierLinks: supplier.trim()
              ? [{ supplier: supplier.trim() }]
              : undefined,
          },
          // First source on a part defaults to preferred.
          isPreferred: sources.length === 0,
        }),
      })
      showSuccess(
        t('sourceAdded'),
        t('sourceAddedDescription', { manufacturer, mpn }),
      )
      setAddOpen(false)
      resetForm()
      await invalidate('manufacturer-parts')
    } catch (error) {
      handleError(error)
    } finally {
      setSaving(false)
    }
  }

  const handleStatusChange = async (
    mappingId: string,
    qualificationStatus: QualificationStatus,
  ) => {
    try {
      await apiFetch(`/api/v1/manufacturer-parts/mappings/${mappingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ qualificationStatus }),
      })
      await invalidate('manufacturer-parts')
    } catch (error) {
      handleError(error)
    }
  }

  const handlePreferred = async (mappingId: string) => {
    try {
      await apiFetch(`/api/v1/manufacturer-parts/mappings/${mappingId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isPreferred: true }),
      })
      await invalidate('manufacturer-parts')
    } catch (error) {
      handleError(error)
    }
  }

  const handleRemove = async (source: AmlSource) => {
    try {
      await apiFetch(`/api/v1/manufacturer-parts/mappings/${source.id}`, {
        method: 'DELETE',
      })
      showSuccess(
        t('sourceRemoved'),
        t('sourceRemovedDescription', {
          manufacturer: source.manufacturerPart.manufacturer,
          mpn: source.manufacturerPart.mpn,
        }),
      )
      await invalidate('manufacturer-parts')
    } catch (error) {
      handleError(error)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle>{t('approvedSources')}</CardTitle>
          <CardDescription>{t('approvedSourcesDescription')}</CardDescription>
        </div>
        {!readOnly && (
          <Button size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1 h-4 w-4" />
            {t('addSource')}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <p className="text-sm text-fg-muted">{t('loading')}</p>
        ) : sources.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('noApprovedSources')}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8"></TableHead>
                <TableHead>{t('manufacturer')}</TableHead>
                <TableHead>{t('supplier')}</TableHead>
                <TableHead>{t('mpn')}</TableHead>
                <TableHead>{tc('description')}</TableHead>
                <TableHead>{tc('status')}</TableHead>
                {!readOnly && <TableHead className="w-10"></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {sources.map((source) => (
                <TableRow key={source.id}>
                  <TableCell>
                    <button
                      type="button"
                      title={
                        source.isPreferred ? t('preferred') : t('makePreferred')
                      }
                      disabled={readOnly}
                      onClick={() => handlePreferred(source.id)}
                      className="disabled:cursor-default"
                    >
                      <Star
                        className={
                          source.isPreferred
                            ? 'h-4 w-4 fill-warning text-warning-fg'
                            : 'h-4 w-4 text-fg-muted'
                        }
                      />
                    </button>
                  </TableCell>
                  <TableCell className="font-medium">
                    {source.manufacturerPart.manufacturer}
                  </TableCell>
                  <TableCell>
                    {source.manufacturerPart.supplierLinks?.[0]?.supplier ??
                      '—'}
                  </TableCell>
                  <TableCell>
                    {source.manufacturerPart.datasheetUrl ? (
                      <a
                        href={source.manufacturerPart.datasheetUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2"
                      >
                        {source.manufacturerPart.mpn}
                      </a>
                    ) : (
                      source.manufacturerPart.mpn
                    )}
                  </TableCell>
                  <TableCell className="text-fg-muted">
                    {source.manufacturerPart.description}
                  </TableCell>
                  <TableCell>
                    {readOnly ? (
                      <Badge
                        variant="plain"
                        className={
                          STATUS_BADGE_VARIANT[source.qualificationStatus]
                        }
                      >
                        {source.qualificationStatus}
                      </Badge>
                    ) : (
                      <Select
                        value={source.qualificationStatus}
                        onValueChange={(value) =>
                          handleStatusChange(
                            source.id,
                            value as QualificationStatus,
                          )
                        }
                      >
                        <SelectTrigger
                          aria-label={t('qualificationStatus')}
                          className="h-8 w-32"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="proposed">
                            {t('proposed')}
                          </SelectItem>
                          <SelectItem value="approved">
                            {t('approved')}
                          </SelectItem>
                          <SelectItem value="obsolete">
                            {t('obsolete')}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </TableCell>
                  {!readOnly && (
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="sm"
                        title={t('removeFromAml')}
                        onClick={() => handleRemove(source)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('addTitle')}</DialogTitle>
            <DialogDescription>{t('addDescription')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-sm font-medium">
                  {t('manufacturerLabel')}
                </label>
                <Input
                  value={manufacturer}
                  onChange={(e) => setManufacturer(e.target.value)}
                  placeholder="Yamaha"
                />
              </div>
              <div>
                <label className="text-sm font-medium">
                  {t('supplierLabel')}
                  {requireSupplier ? t('supplierRequiredMark') : ''}
                </label>
                <Input
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="Nord Gear"
                  list="aml-supplier-options"
                />
                <datalist id="aml-supplier-options">
                  {Array.from(
                    new Set(
                      sources
                        .map(
                          (source) =>
                            source.manufacturerPart.supplierLinks?.[0]
                              ?.supplier,
                        )
                        .filter((value): value is string => Boolean(value)),
                    ),
                  ).map((value) => (
                    <option key={value} value={value} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="text-sm font-medium">{t('mpnLabel')}</label>
                <Input
                  value={mpn}
                  onChange={(e) => setMpn(e.target.value)}
                  placeholder="350XYZ"
                />
              </div>
            </div>
            <div>
              <label className="text-sm font-medium">{tc('description')}</label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
              />
            </div>
            <div>
              <label className="text-sm font-medium">{t('datasheetUrl')}</label>
              <Input
                value={datasheetUrl}
                onChange={(e) => setDatasheetUrl(e.target.value)}
                placeholder="https://…"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              {tc('cancel')}
            </Button>
            <Button onClick={handleAdd} disabled={saving}>
              {saving ? tc('adding') : t('addSource')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
