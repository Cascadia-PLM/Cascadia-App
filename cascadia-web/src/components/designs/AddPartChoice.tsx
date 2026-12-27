// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useId } from 'react'
import { PackagePlus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { addPartChoice_i18n_namespace } from './AddPartChoice.i18n'
import type { ReactNode } from 'react'

/**
 * The steps of a dialog that opens on this choice. 'existing' is the
 * dialog's original body; 'create' is the in-place part form.
 */
export type AddPartStep = 'choose' | 'existing' | 'create'

interface AddPartChoiceProps {
  /** What "Create New" will do, in this dialog's terms. */
  createDescription: string
  /** What "Use Existing" will do. */
  existingDescription: string
  onCreateNew: () => void
  onUseExisting: () => void
}

/**
 * The choice an add-part dialog opens on: make a new part here, or bring in
 * one that exists. Shared by the design's Add Part and the tree's Add Child,
 * which differ only in what each choice then does.
 */
export function AddPartChoice({
  createDescription,
  existingDescription,
  onCreateNew,
  onUseExisting,
}: AddPartChoiceProps) {
  const { t } = useTranslation(addPartChoice_i18n_namespace)
  return (
    <div className="flex items-stretch gap-4 py-2">
      <ChoiceButton
        icon={<PackagePlus className="h-8 w-8" />}
        title={t('createNew')}
        description={createDescription}
        onClick={onCreateNew}
        data-testid="add-part-create-new"
      />
      <div
        role="separator"
        aria-orientation="vertical"
        className="w-px self-stretch bg-surface-strong"
      />
      <ChoiceButton
        icon={<Search className="h-8 w-8" />}
        title={t('useExisting')}
        description={existingDescription}
        onClick={onUseExisting}
        data-testid="add-part-use-existing"
      />
    </div>
  )
}

function ChoiceButton({
  icon,
  title,
  description,
  onClick,
  'data-testid': testId,
}: {
  icon: ReactNode
  title: string
  description: string
  onClick: () => void
  'data-testid': string
}) {
  // The visible title is the accessible name; the description stays a
  // description, so a screen reader announces "Create New" and not the
  // whole paragraph.
  const titleId = useId()
  const descriptionId = useId()
  return (
    <button
      type="button"
      onClick={onClick}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      data-testid={testId}
      className="flex flex-1 flex-col items-center gap-2 rounded-lg border border-border px-4 py-6 text-center text-fg-secondary transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent-fg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {icon}
      <span id={titleId} className="font-medium text-fg">
        {title}
      </span>
      <span id={descriptionId} className="text-sm">
        {description}
      </span>
    </button>
  )
}
