// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Building2, FolderKanban, GitBranch } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { getImportConfig } from '@cascadia/commons/import'
import { BRANCH_TYPES } from '@cascadia/commons/versioning/branch-types'
import { contextSelectStep_i18n_namespace } from './ContextSelectStep.i18n'
import type { ImportContext, ImportItemType } from '@cascadia/commons/import'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select'
import { Badge, Checkbox, FormField } from '@/components/ui'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import {
  authSessionQuery,
  designBranchesQuery,
  designListQuery,
  designStatusQuery,
  programListQuery,
} from '@/query'

interface Design {
  id: string
  name: string
  code: string
  programId: string
  designType: string
}

interface Branch {
  id: string
  name: string
  branchType: 'main' | 'eco' | 'workspace' | 'release'
  isLocked: boolean
}

interface ContextSelectStepProps {
  itemType?: ImportItemType
  initialProgramId?: string
  initialDesignId?: string
  initialBranchId?: string
  value: ImportContext | null // Used by parent to track context state
  onChange: (context: ImportContext | null) => void
}

/**
 * Step 1: Select Program, Design, and optionally Branch for import context.
 * For Issues, only optional program selection is shown (no design/branch).
 */
export function ContextSelectStep({
  itemType = 'Part',
  initialProgramId,
  initialDesignId,
  initialBranchId,
  value: _value, // Used by parent to track context state
  onChange,
}: ContextSelectStepProps) {
  const { t } = useTranslation(contextSelectStep_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const config = getImportConfig(itemType)
  const requiresDesign = config.requiresDesign

  const [selectedProgramId, setSelectedProgramId] = useState<
    string | undefined
  >(initialProgramId)
  const [selectedDesignId, setSelectedDesignId] = useState<string | undefined>(
    initialDesignId,
  )
  const [selectedBranchId, setSelectedBranchId] = useState<string | undefined>(
    initialBranchId,
  )
  const [importAsReleased, setImportAsReleased] = useState(false)

  // The three cascading lists, each enabled by the one above it.
  const { data: session } = useQuery(authSessionQuery())
  const isSystemAdmin = session?.setupStatus?.isAdmin ?? false
  const { data: programs = [], isPending: loadingPrograms } =
    useQuery(programListQuery())
  const { data: designs = [], isFetching: loadingDesigns } = useQuery(
    designListQuery<Design>(selectedProgramId || undefined),
  )
  const { data: branches = [], isFetching: loadingBranches } = useQuery(
    designBranchesQuery<Branch>(selectedDesignId ?? ''),
  )
  const { data: designStatus = null } = useQuery(
    designStatusQuery(selectedDesignId ?? '', Boolean(selectedDesignId)),
  )

  // Auto-select when a level offers exactly one choice.
  useEffect(() => {
    if (!selectedProgramId) {
      setSelectedDesignId(undefined)
      return
    }
    const onlyDesign = designs.length === 1 ? designs[0] : undefined
    if (onlyDesign) setSelectedDesignId(onlyDesign.id)
  }, [selectedProgramId, designs])

  // Branch defaults follow the design's phase: under change control, the one
  // unlocked branch if there is exactly one; before release, main.
  useEffect(() => {
    if (!selectedDesignId || !designStatus) {
      setSelectedBranchId(undefined)
      return
    }
    if (importAsReleased) {
      setSelectedBranchId(undefined)
      return
    }
    if (designStatus.protection.isMainBranchProtected) {
      const unlocked = branches.filter(
        (b) => !b.isLocked && b.branchType !== 'main',
      )
      const onlyUnlocked = unlocked.length === 1 ? unlocked[0] : undefined
      if (onlyUnlocked) setSelectedBranchId(onlyUnlocked.id)
    } else {
      const mainBranch = branches.find((b) => b.branchType === 'main')
      if (mainBranch) setSelectedBranchId(mainBranch.id)
    }
  }, [selectedDesignId, designStatus, branches, importAsReleased])

  // Update context when selection changes
  useEffect(() => {
    // For items that don't require design (like Issues), context is always valid
    if (!requiresDesign) {
      onChange({
        programId: selectedProgramId,
        itemType,
      })
      return
    }

    if (!selectedProgramId || !selectedDesignId || !designStatus) {
      onChange(null)
      return
    }

    const phase = designStatus.protection.phase

    // For post-release, require branch selection
    if (phase === 'post-release' && !selectedBranchId && !importAsReleased) {
      onChange(null)
      return
    }

    onChange({
      programId: selectedProgramId,
      designId: selectedDesignId,
      branchId: importAsReleased ? undefined : selectedBranchId,
      designPhase: phase,
      itemType,
      importAsReleased,
    })
  }, [
    selectedProgramId,
    selectedDesignId,
    selectedBranchId,
    designStatus,
    onChange,
    requiresDesign,
    itemType,
    importAsReleased,
  ])

  const isPostRelease = designStatus?.protection.phase === 'post-release'

  // Filter available branches for post-release (exclude main, locked)
  const availableBranches = isPostRelease
    ? branches.filter((b) => !b.isLocked && b.branchType !== 'main')
    : branches.filter((b) => b.branchType === 'main')

  return (
    <div className="space-y-4 px-2">
      <div className="text-center mb-4">
        <h3 className="text-base font-semibold text-fg">
          {requiresDesign
            ? t('headingRequiresDesign', {
                itemType: config.pluralLabel.toLowerCase(),
              })
            : t('headingSelectProgram', {
                itemType: config.pluralLabel.toLowerCase(),
              })}
        </h3>
        <p className="text-sm text-fg-secondary mt-1">
          {requiresDesign
            ? t('subheadingRequiresDesign', {
                itemType: config.pluralLabel.toLowerCase(),
              })
            : t('subheadingSelectProgram', {
                itemType: config.pluralLabel.toLowerCase(),
              })}
        </p>
      </div>

      {/* Program Selection */}
      <FormField
        label={tc('program')}
        required={requiresDesign}
        helpText={
          requiresDesign ? t('programHelpRequired') : t('programHelpOptional')
        }
      >
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-fg-subtle" />
          <Select
            value={selectedProgramId}
            onValueChange={setSelectedProgramId}
            disabled={loadingPrograms}
          >
            <SelectTrigger className="flex-1">
              <SelectValue placeholder={t('selectProgramPlaceholder')} />
            </SelectTrigger>
            <SelectContent>
              {programs.map((program) => (
                <SelectItem key={program.id} value={program.id}>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-fg-muted">
                      {program.code}
                    </span>
                    <span>{program.name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </FormField>

      {/* Design Selection - only shown for items that require design */}
      {requiresDesign && (
        <FormField
          label={tc('design')}
          required
          helpText={t('designHelp', {
            itemType: config.pluralLabel.toLowerCase(),
          })}
        >
          <div className="flex items-center gap-2">
            <FolderKanban className="h-5 w-5 text-fg-subtle" />
            <Select
              value={selectedDesignId}
              onValueChange={setSelectedDesignId}
              disabled={!selectedProgramId || loadingDesigns}
            >
              <SelectTrigger className="flex-1">
                <SelectValue
                  placeholder={
                    !selectedProgramId
                      ? t('selectProgramFirst')
                      : loadingDesigns
                        ? t('loadingDesigns')
                        : t('selectDesignPlaceholder')
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {designs.map((design) => (
                  <SelectItem key={design.id} value={design.id}>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-fg-muted">
                        {design.code}
                      </span>
                      <span>{design.name}</span>
                      <Badge variant="outline" className="text-xs ml-2">
                        {design.designType}
                      </Badge>
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </FormField>
      )}

      {/* A migration/import exception, not an alternative revision editor. */}
      {requiresDesign && selectedDesignId && isSystemAdmin && (
        <div className="rounded-lg border border-accent bg-accent-soft p-3">
          <div className="flex items-start gap-3">
            <Checkbox
              id="importAsReleased"
              checked={importAsReleased}
              onCheckedChange={(checked) =>
                setImportAsReleased(checked === true)
              }
              className="mt-0.5"
            />
            <div className="space-y-1">
              <label
                htmlFor="importAsReleased"
                className="cursor-pointer text-sm font-medium text-accent-fg"
              >
                {t('importAsReleasedLabel')}
              </label>
              <p className="text-xs text-accent-fg">
                {t('importAsReleasedHelp')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Branch Selection (only for post-release designs that require design) */}
      {requiresDesign &&
        selectedDesignId &&
        designStatus &&
        !importAsReleased && (
          <FormField
            label={tc('branch')}
            required={isPostRelease}
            helpText={
              isPostRelease
                ? t('branchHelpPostRelease', {
                    itemType: config.pluralLabel.toLowerCase(),
                  })
                : t('branchHelpPreRelease', {
                    itemType: config.pluralLabel,
                  })
            }
          >
            <div className="flex items-center gap-2">
              <GitBranch className="h-5 w-5 text-fg-subtle" />
              <Select
                value={selectedBranchId}
                onValueChange={setSelectedBranchId}
                disabled={loadingBranches || !isPostRelease}
              >
                <SelectTrigger className="flex-1">
                  <SelectValue
                    placeholder={
                      loadingBranches
                        ? t('loadingBranches')
                        : isPostRelease
                          ? t('selectBranchPlaceholder')
                          : 'main'
                    }
                  />
                </SelectTrigger>
                <SelectContent>
                  {availableBranches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      <div className="flex items-center gap-2">
                        {branch.branchType === BRANCH_TYPES.changeOrder && (
                          <Badge variant="default" className="text-xs">
                            ECO
                          </Badge>
                        )}
                        {branch.branchType === 'workspace' && (
                          <Badge variant="secondary" className="text-xs">
                            WS
                          </Badge>
                        )}
                        <span>{branch.name}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </FormField>
        )}

      {/* Status Info - only shown for items that require design */}
      {requiresDesign && designStatus && (
        <div
          className={`p-3 rounded-lg text-sm ${
            importAsReleased
              ? 'bg-accent-soft border border-accent'
              : isPostRelease
                ? 'bg-warning-soft border border-warning-border'
                : 'bg-success-soft border border-success-border'
          }`}
        >
          <div className="flex items-start gap-2">
            <AlertCircle
              className={`h-4 w-4 mt-0.5 shrink-0 ${
                importAsReleased
                  ? 'text-accent-fg'
                  : isPostRelease
                    ? 'text-warning-fg'
                    : 'text-success-fg'
              }`}
            />
            <div>
              <p
                className={`font-medium ${importAsReleased ? 'text-accent-fg' : isPostRelease ? 'text-warning-fg' : 'text-success-fg'}`}
              >
                {importAsReleased
                  ? t('statusExistingRelease')
                  : isPostRelease
                    ? t('statusPostRelease')
                    : t('statusPreRelease')}
              </p>
              <p
                className={`text-xs ${importAsReleased ? 'text-accent-fg' : isPostRelease ? 'text-warning-fg' : 'text-success-fg'}`}
              >
                {importAsReleased
                  ? t('statusExistingReleaseHelp')
                  : isPostRelease
                    ? t('statusPostReleaseHelp')
                    : t('statusPreReleaseHelp')}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
