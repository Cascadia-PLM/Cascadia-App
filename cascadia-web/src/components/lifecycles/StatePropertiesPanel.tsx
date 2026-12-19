// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { X } from 'lucide-react'
import { StateApproversPanel } from './StateApproversPanel'
import type { LifecycleState } from '@cascadia/commons/lifecycles/types'
import type { LifecyclePhaseConfig } from '@cascadia/commons/types/lifecycle'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui'

interface StatePropertiesPanelProps {
  state: LifecycleState
  onUpdate: (state: LifecycleState) => void
  onClose: () => void
  /** Workflow definition ID - required for managing approvers */
  workflowDefinitionId?: string
  /** Available lifecycle phases to assign to this state */
  phases?: Array<LifecyclePhaseConfig>
}

const colorOptions = [
  { value: 'gray', label: 'Gray', class: 'bg-surface-stronger' },
  { value: 'blue', label: 'Blue', class: 'bg-accent-soft' },
  { value: 'green', label: 'Green', class: 'bg-success-border' },
  { value: 'yellow', label: 'Yellow', class: 'bg-warning-border' },
  { value: 'orange', label: 'Orange', class: 'bg-warning-border' },
  { value: 'red', label: 'Red', class: 'bg-danger-border' },
  { value: 'purple', label: 'Purple', class: 'bg-purple-400' },
  { value: 'cyan', label: 'Cyan', class: 'bg-accent-soft' },
]

export function StatePropertiesPanel({
  state,
  onUpdate,
  onClose,
  workflowDefinitionId,
  phases,
}: StatePropertiesPanelProps) {
  // Helper to update state and immediately propagate changes
  const handleChange = (updates: Partial<LifecycleState>) => {
    onUpdate({ ...state, ...updates })
  }

  return (
    <Card className="w-80 shadow-lg">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-base">State Properties</CardTitle>
          <Button
            aria-label="Close"
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-6 w-6"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* State ID (readonly) */}
        <div className="space-y-1.5">
          <Label htmlFor="stateId" className="text-xs">
            State ID
          </Label>
          <Input
            id="stateId"
            value={state.id}
            disabled
            className="h-8 text-sm bg-surface-muted"
          />
        </div>

        {/* State Name */}
        <div className="space-y-1.5">
          <Label htmlFor="stateName" className="text-xs">
            Name
          </Label>
          <Input
            id="stateName"
            value={state.name}
            onChange={(e) => handleChange({ name: e.target.value })}
            className="h-8 text-sm"
            placeholder="e.g., Draft, Released"
          />
        </div>

        {/* Color */}
        <div className="space-y-1.5">
          <Label className="text-xs">Color</Label>
          <Select
            value={state.color || 'gray'}
            onValueChange={(value) => handleChange({ color: value })}
          >
            <SelectTrigger aria-label="Color" className="h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {colorOptions.map((color) => (
                <SelectItem key={color.value} value={color.value}>
                  <div className="flex items-center gap-2">
                    <div className={`w-3 h-3 rounded-full ${color.class}`} />
                    {color.label}
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Phase */}
        {phases && phases.length > 0 && (
          <div className="space-y-1.5">
            <Label className="text-xs">Phase</Label>
            <Select
              value={state.phaseId || '__unassigned__'}
              onValueChange={(value) =>
                handleChange({
                  phaseId: value === '__unassigned__' ? undefined : value,
                })
              }
            >
              <SelectTrigger aria-label="Phase" className="h-8 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__unassigned__">Unassigned</SelectItem>
                {phases.map((phase) => (
                  <SelectItem key={phase.id} value={phase.id}>
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-2 h-2 rounded-full bg-${phase.color || 'slate'}-400`}
                      />
                      {phase.name}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Description */}
        <div className="space-y-1.5">
          <Label htmlFor="stateDescription" className="text-xs">
            Description
          </Label>
          <textarea
            id="stateDescription"
            value={state.description || ''}
            onChange={(e) => handleChange({ description: e.target.value })}
            className="w-full h-20 px-3 py-2 text-sm rounded-md border border-border-strong bg-surface resize-none"
            placeholder="What does this state represent?"
          />
        </div>

        {/* State Type Flags */}
        <div className="space-y-2">
          <Label className="text-xs">State Type</Label>
          <div className="flex flex-col gap-2">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={state.isInitial || false}
                onChange={(e) =>
                  handleChange({
                    isInitial: e.target.checked,
                    // Can't be both initial and final
                    isFinal: e.target.checked ? false : state.isFinal,
                  })
                }
                className="rounded border-border-strong"
              />
              <span className="text-sm text-fg-secondary">Initial State</span>
              <span className="text-xs text-fg-muted">
                (workflow starts here)
              </span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={state.isFinal || false}
                onChange={(e) =>
                  handleChange({
                    isFinal: e.target.checked,
                    // Can't be both initial and final
                    isInitial: e.target.checked ? false : state.isInitial,
                    finalKind: e.target.checked ? state.finalKind : undefined,
                  })
                }
                className="rounded border-border-strong"
              />
              <span className="text-sm text-fg-secondary">Final State</span>
              <span className="text-xs text-fg-muted">
                (workflow ends here)
              </span>
            </label>
          </div>
        </div>

        {/* What completing the workflow in this state means. Change-order
            workflows fail closed without it — never inferred from the name. */}
        {state.isFinal && (
          <div className="space-y-1.5">
            <Label className="text-xs">On Completion</Label>
            <Select
              value={state.finalKind ?? ''}
              onValueChange={(value) =>
                handleChange({
                  finalKind: value as LifecycleState['finalKind'],
                })
              }
            >
              <SelectTrigger aria-label="On Completion" className="h-8 text-sm">
                <SelectValue placeholder="Choose release or cancel…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="release">
                  Release — merge branches, assign revisions
                </SelectItem>
                <SelectItem value="cancel">
                  Cancel — archive branches without merging
                </SelectItem>
              </SelectContent>
            </Select>
            {!state.finalKind && (
              <p className="text-xs text-warning-fg">
                Required for change-order workflows: choose what completing the
                workflow here does.
              </p>
            )}
          </div>
        )}

        {/* Approvers Section - only shown when editing an existing workflow */}
        {workflowDefinitionId && (
          <div className="border-t pt-4">
            <StateApproversPanel
              workflowDefinitionId={workflowDefinitionId}
              stateId={state.id}
            />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
