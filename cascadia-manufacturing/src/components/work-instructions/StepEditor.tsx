// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Boxes,
  ChevronDown,
  ChevronUp,
  FormInput,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Type,
  Upload,
  Variable,
} from 'lucide-react'
import { ParametricBlockEditor } from './ParametricBlockEditor'
import { DataFieldBlockEditor } from './DataFieldBlockEditor'
import { AssemblyBlockEditor } from './AssemblyBlockEditor'
import { stepImageUrl } from './StepBlockView'
import type {
  StepContent,
  StepContentBlock,
  WorkInstructionOperation,
  WorkInstructionStep,
} from '@/items/types/work-instruction'
import { NativeSelect } from '@/components/ui/NativeSelect'
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Input,
  Textarea,
} from '@/components/ui'
import { cn } from '@/utils'
import { uploadItemFiles } from '@/api/item-files'

interface StepEditorProps {
  steps: Array<WorkInstructionStep>
  workInstructionId: string
  onAddStep: (step: Partial<WorkInstructionStep>) => Promise<void>
  onUpdateStep: (
    stepId: string,
    data: Partial<WorkInstructionStep>,
  ) => Promise<void>
  onDeleteStep: (stepId: string) => void | Promise<void>
  onReorderSteps: (
    steps: Array<{ id: string; orderIndex: number }>,
  ) => Promise<void>
  onError?: (error: Error) => void
  isLoading?: boolean
  /**
   * The branch the edit session's checkout lock is held on. Step images are
   * files on the work instruction, and the server refuses an upload that does
   * not name the working copy's branch.
   */
  uploadBranchId?: string | null
  // Operations support
  operations?: Array<WorkInstructionOperation>
  onAssignToOperation?: (
    stepId: string,
    operationId: string | null,
  ) => Promise<void>
}

interface StepBlockEditorProps {
  block: StepContentBlock
  workInstructionId: string
  uploadBranchId?: string | null
  /**
   * Change some of this block's fields. Preferred over `onUpdate` for anything
   * debounced: a patch is merged into the block as it is when the timer
   * fires, where a whole block captured when the timer was set would write
   * back every other field as it was then.
   */
  onPatch: (patch: Partial<StepContentBlock>) => void
  /** Replace the block. */
  onUpdate: (block: StepContentBlock) => void
  onDelete: () => void
  onError?: (error: Error) => void
}

function StepBlockEditor({
  block,
  workInstructionId,
  uploadBranchId,
  onPatch,
  onUpdate,
  onDelete,
  onError,
}: StepBlockEditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const handleFileUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      onError?.(new Error('Please select an image file'))
      return
    }

    setUploading(true)
    try {
      // The shared helper, not a hand-rolled fetch: it sends the branch the
      // server requires and unwraps the `{ data: { files } }` envelope. The
      // fetch that used to live here did neither, so an upload either was
      // refused or succeeded and was then thrown away.
      const [uploadedFile] = await uploadItemFiles(workInstructionId, [file], {
        branchId: uploadBranchId ?? undefined,
      })
      if (!uploadedFile) {
        throw new Error('The upload finished but returned no file')
      }
      onPatch({ fileId: uploadedFile.id, alt: block.alt || file.name })
    } catch (error) {
      onError?.(error as Error)
    } finally {
      setUploading(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files[0]
    if (file) {
      handleFileUpload(file)
    }
  }

  // Local state for text content to prevent typing lag
  const [localText, setLocalText] = useState(block.content || '')
  const [localCaption, setLocalCaption] = useState(block.caption || '')
  const [localAlt, setLocalAlt] = useState(block.alt || '')
  const textTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined)
  const captionTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined)
  const altTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined)

  // Sync from props when block identity changes externally
  useEffect(() => {
    setLocalText(block.content || '')
    setLocalCaption(block.caption || '')
    setLocalAlt(block.alt || '')
  }, [block.id])

  if (block.type === 'text') {
    return (
      <div className="relative group">
        <Textarea
          value={localText}
          onChange={(e) => {
            const val = e.target.value
            setLocalText(val)
            // Debounce the parent update
            if (textTimeoutRef.current) clearTimeout(textTimeoutRef.current)
            textTimeoutRef.current = setTimeout(() => {
              onPatch({ content: val })
            }, 300)
          }}
          placeholder="Enter instruction text..."
          rows={3}
          className="pr-10"
        />
        <Button
          aria-label="Delete"
          variant="ghost"
          size="icon"
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4 text-danger-fg" />
        </Button>
      </div>
    )
  }

  if (block.type === 'image') {
    return (
      <div className="relative group border rounded-lg p-4 bg-surface-muted">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) handleFileUpload(file)
          }}
        />
        <div
          className={cn(
            'flex items-center justify-center min-h-[100px] transition-colors rounded-lg',
            dragOver && 'bg-accent-soft border-2 border-dashed border-accent',
          )}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
        >
          {uploading ? (
            <div className="text-center py-8">
              <Loader2 className="h-8 w-8 mx-auto mb-2 animate-spin text-accent-fg" />
              <p className="text-sm text-fg-muted">Uploading image...</p>
            </div>
          ) : block.fileId ? (
            <div className="text-center w-full">
              <img
                src={stepImageUrl(block.fileId)}
                alt={block.alt || 'Step image'}
                className="max-w-full max-h-64 rounded mx-auto"
              />
              <div className="mt-3 flex justify-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload className="h-4 w-4 mr-2" />
                  Replace Image
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onPatch({ fileId: undefined, alt: undefined })}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Remove
                </Button>
              </div>
            </div>
          ) : (
            <div
              className="text-center py-8 cursor-pointer w-full"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-8 w-8 mx-auto mb-2 text-fg-subtle" />
              <p className="text-sm font-medium text-fg-secondary">
                Click to upload or drag and drop
              </p>
              <p className="text-xs text-fg-muted mt-1">
                PNG, JPG, GIF up to 10MB
              </p>
            </div>
          )}
        </div>
        <Input
          placeholder="Image caption (optional)"
          className="mt-3"
          value={localCaption}
          onChange={(e) => {
            const val = e.target.value
            setLocalCaption(val)
            if (captionTimeoutRef.current)
              clearTimeout(captionTimeoutRef.current)
            captionTimeoutRef.current = setTimeout(() => {
              onPatch({ caption: val })
            }, 300)
          }}
        />
        <Input
          placeholder="Alt text for accessibility"
          className="mt-2"
          value={localAlt}
          onChange={(e) => {
            const val = e.target.value
            setLocalAlt(val)
            if (altTimeoutRef.current) clearTimeout(altTimeoutRef.current)
            altTimeoutRef.current = setTimeout(() => {
              onPatch({ alt: val })
            }, 300)
          }}
        />
        <Button
          aria-label="Delete"
          variant="ghost"
          size="icon"
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity h-6 w-6"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4 text-danger-fg" />
        </Button>
      </div>
    )
  }

  if (block.type === 'parametric') {
    return (
      <ParametricBlockEditor
        block={block}
        workInstructionId={workInstructionId}
        branchId={uploadBranchId}
        onUpdate={onUpdate}
        onDelete={onDelete}
        onError={onError}
      />
    )
  }

  if (block.type === 'assembly') {
    return (
      <AssemblyBlockEditor
        block={block}
        workInstructionId={workInstructionId}
        onUpdate={onUpdate}
        onDelete={onDelete}
      />
    )
  }

  return (
    <DataFieldBlockEditor
      block={block}
      onUpdate={onUpdate}
      onDelete={onDelete}
    />
  )
}

/** JSON with object keys sorted, so two equal contents compare equal however
 * each was assembled — the server re-serialises a step in schema order. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) =>
            a.localeCompare(b),
          ),
        )
      : inner,
  )
}

interface SingleStepEditorProps {
  step: WorkInstructionStep
  index: number
  workInstructionId: string
  uploadBranchId?: string | null
  isExpanded: boolean
  onToggleExpand: () => void
  onUpdate: (data: Partial<WorkInstructionStep>) => void
  onDelete: () => void
  onMoveUp: () => void
  onMoveDown: () => void
  canMoveUp: boolean
  canMoveDown: boolean
  onError?: (error: Error) => void
  // Operations support
  operations?: Array<WorkInstructionOperation>
  onAssignToOperation?: (
    stepId: string,
    operationId: string | null,
  ) => Promise<void>
}

function SingleStepEditor({
  step,
  index,
  workInstructionId,
  uploadBranchId,
  isExpanded,
  onToggleExpand,
  onUpdate,
  onDelete,
  onMoveUp,
  onMoveDown,
  canMoveUp,
  canMoveDown,
  onError,
  operations,
  onAssignToOperation,
}: SingleStepEditorProps) {
  // Local state for title to prevent typing lag
  const [localTitle, setLocalTitle] = useState(step.title || '')
  const titleTimeoutRef = useRef<NodeJS.Timeout | undefined>(undefined)

  // Sync from props only when step identity changes
  useEffect(() => {
    setLocalTitle(step.title || '')
  }, [step.id])

  // The step's blocks as they are being edited.
  //
  // Every block edit used to be computed from `step.content` — the server's
  // copy, which only catches up after the debounced save and its refetch,
  // most of a second later. Two edits inside that window each started from
  // the same stale list, and the second save overwrote the first: add a block
  // and type in another, or type in two blocks in turn, and one change was
  // silently lost. So the working copy lives here, every edit builds on the
  // last one, and the server's copy is adopted only when there is nothing
  // local it would overwrite.
  const [blocks, setBlocks] = useState(step.content.blocks)
  const blocksRef = useRef(blocks)
  const dirtyRef = useRef(false)

  useEffect(() => {
    const incoming = step.content.blocks
    if (dirtyRef.current) {
      // Our own save coming back round: the edit has landed.
      if (stableJson(incoming) === stableJson(blocksRef.current)) {
        dirtyRef.current = false
      }
      return
    }
    blocksRef.current = incoming
    setBlocks(incoming)
  }, [step.content])

  const commitBlocks = (next: Array<StepContentBlock>) => {
    blocksRef.current = next
    dirtyRef.current = true
    setBlocks(next)
    const content: StepContent = { blocks: next }
    onUpdate({ content })
  }

  const patchBlock = (blockId: string, patch: Partial<StepContentBlock>) =>
    commitBlocks(
      blocksRef.current.map((b) => (b.id === blockId ? { ...b, ...patch } : b)),
    )

  const replaceBlock = (updatedBlock: StepContentBlock) =>
    commitBlocks(
      blocksRef.current.map((b) =>
        b.id === updatedBlock.id ? updatedBlock : b,
      ),
    )

  const deleteBlock = (blockId: string) =>
    commitBlocks(blocksRef.current.filter((b) => b.id !== blockId))

  const addBlock = (type: StepContentBlock['type']) => {
    const newBlock: StepContentBlock = {
      id: crypto.randomUUID(),
      type,
      content: type === 'text' ? '' : undefined,
      fieldType: type === 'dataField' ? 'text' : undefined,
      fieldLabel: type === 'dataField' ? '' : undefined,
      fieldRequired: type === 'dataField' ? false : undefined,
      assembly: type === 'assembly' ? { parts: [] } : undefined,
    }
    commitBlocks([...blocksRef.current, newBlock])
  }

  return (
    <Card className="mb-4">
      <CardHeader className="pb-3">
        <div className="flex items-center gap-3">
          <div className="flex flex-col gap-0.5">
            <Button
              aria-label="Move up"
              variant="ghost"
              size="icon"
              className="h-5 w-5"
              onClick={onMoveUp}
              disabled={!canMoveUp}
            >
              <ChevronUp className="h-3 w-3" />
            </Button>
            <Button
              aria-label="Move down"
              variant="ghost"
              size="icon"
              className="h-5 w-5"
              onClick={onMoveDown}
              disabled={!canMoveDown}
            >
              <ChevronDown className="h-3 w-3" />
            </Button>
          </div>
          <div
            className="flex-1 cursor-pointer flex items-center gap-3"
            onClick={onToggleExpand}
          >
            <span className="flex items-center justify-center h-8 w-8 rounded-full bg-accent-soft text-accent-fg font-medium text-sm">
              {index + 1}
            </span>
            <Input
              value={localTitle}
              onChange={(e) => {
                e.stopPropagation()
                const val = e.target.value
                setLocalTitle(val)
                if (titleTimeoutRef.current)
                  clearTimeout(titleTimeoutRef.current)
                titleTimeoutRef.current = setTimeout(() => {
                  onUpdate({ title: val })
                }, 300)
              }}
              onClick={(e) => e.stopPropagation()}
              placeholder={`Step ${index + 1}`}
              className="flex-1 font-medium"
            />
          </div>
          <div className="flex items-center gap-1">
            {/* Move to Operation dropdown */}
            {operations && operations.length > 0 && onAssignToOperation && (
              <NativeSelect
                aria-label="Operation"
                size="sm"
                value={step.operationId || ''}
                onChange={(e) => {
                  const value = e.target.value || null
                  onAssignToOperation(step.id, value)
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <option value="">No operation</option>
                {operations.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.title}
                  </option>
                ))}
              </NativeSelect>
            )}
            <Button
              aria-label="Toggle details"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={(e) => {
                e.stopPropagation()
                onToggleExpand()
              }}
            >
              {isExpanded ? (
                <ChevronUp className="h-4 w-4 text-fg-muted" />
              ) : (
                <ChevronDown className="h-4 w-4 text-fg-muted" />
              )}
            </Button>
            <Button
              aria-label="Delete"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-danger-fg hover:text-danger-fg"
              onClick={(e) => {
                e.stopPropagation()
                onDelete()
              }}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </CardHeader>
      {isExpanded && (
        <CardContent className="space-y-4">
          {blocks.map((block) => (
            <StepBlockEditor
              key={block.id}
              block={block}
              workInstructionId={workInstructionId}
              uploadBranchId={uploadBranchId}
              onPatch={(patch) => patchBlock(block.id, patch)}
              onUpdate={replaceBlock}
              onDelete={() => deleteBlock(block.id)}
              onError={onError}
            />
          ))}

          {blocks.length === 0 && (
            <div className="text-center py-8 text-fg-muted">
              <p className="mb-4">
                No content yet. Add a block to get started.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 justify-center pt-2 border-t">
            <Button
              variant="outline"
              size="sm"
              onClick={() => addBlock('text')}
            >
              <Type className="h-4 w-4 mr-2" />
              Add Text
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => addBlock('image')}
            >
              <ImageIcon className="h-4 w-4 mr-2" />
              Add Image
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => addBlock('parametric')}
            >
              <Variable className="h-4 w-4 mr-2" />
              Add Parametric Value
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => addBlock('dataField')}
            >
              <FormInput className="h-4 w-4 mr-2" />
              Add Data Field
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => addBlock('assembly')}
            >
              <Boxes className="h-4 w-4 mr-2" />
              Add 3D Assembly
            </Button>
          </div>
        </CardContent>
      )}
    </Card>
  )
}

export function StepEditor({
  steps,
  workInstructionId,
  onAddStep,
  onUpdateStep,
  onDeleteStep,
  onReorderSteps,
  onError,
  isLoading,
  uploadBranchId,
  operations,
  onAssignToOperation,
}: StepEditorProps) {
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(new Set())
  const pendingUpdatesRef = useRef(
    new Map<
      string,
      { timer: NodeJS.Timeout; data: Partial<WorkInstructionStep> }
    >(),
  )
  const onUpdateStepRef = useRef(onUpdateStep)
  onUpdateStepRef.current = onUpdateStep

  const toggleExpand = (stepId: string) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev)
      if (next.has(stepId)) {
        next.delete(stepId)
      } else {
        next.add(stepId)
      }
      return next
    })
  }

  // Debounced update to avoid too many API calls.
  //
  // A step's title and its content arrive as separate partial updates, so the
  // pending one is merged into, not replaced: replacing it dropped a title
  // typed just before a block edit (or the reverse) on the floor.
  const debouncedUpdate = useCallback(
    (stepId: string, data: Partial<WorkInstructionStep>) => {
      const pending = pendingUpdatesRef.current.get(stepId)
      if (pending) clearTimeout(pending.timer)

      const merged = { ...pending?.data, ...data }
      const timer = setTimeout(() => {
        pendingUpdatesRef.current.delete(stepId)
        void onUpdateStepRef.current(stepId, merged)
      }, 500)

      pendingUpdatesRef.current.set(stepId, { timer, data: merged })
    },
    [],
  )

  // Leaving the editor inside the debounce window sends what is pending now
  // rather than half a second after the editor is gone.
  useEffect(() => {
    const pendingUpdates = pendingUpdatesRef.current
    return () => {
      for (const [stepId, { timer, data }] of pendingUpdates) {
        clearTimeout(timer)
        void onUpdateStepRef.current(stepId, data)
      }
      pendingUpdates.clear()
    }
  }, [])

  const handleAddStep = async () => {
    const newOrderIndex = steps.length
    await onAddStep({
      orderIndex: newOrderIndex,
      title: '',
      content: { blocks: [] },
    })
  }

  const handleMoveStep = async (
    currentIndex: number,
    direction: 'up' | 'down',
  ) => {
    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= steps.length) return

    const newSteps = [...steps]
    const [movedStep] = newSteps.splice(currentIndex, 1)
    if (!movedStep) return
    newSteps.splice(targetIndex, 0, movedStep)

    const reorderedSteps = newSteps.map((step, idx) => ({
      id: step.id,
      orderIndex: idx,
    }))

    await onReorderSteps(reorderedSteps)
  }

  const sortedSteps = [...steps].sort((a, b) => a.orderIndex - b.orderIndex)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-fg">Steps</h3>
        <Button onClick={handleAddStep} disabled={isLoading}>
          <Plus className="h-4 w-4 mr-2" />
          Add Step
        </Button>
      </div>

      {sortedSteps.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-fg-muted mb-4">
              No steps yet. Click "Add Step" to create your first step.
            </p>
            <Button onClick={handleAddStep} disabled={isLoading}>
              <Plus className="h-4 w-4 mr-2" />
              Add First Step
            </Button>
          </CardContent>
        </Card>
      ) : (
        sortedSteps.map((step, index) => (
          <SingleStepEditor
            key={step.id}
            step={step}
            index={index}
            workInstructionId={workInstructionId}
            uploadBranchId={uploadBranchId}
            isExpanded={expandedSteps.has(step.id)}
            onToggleExpand={() => toggleExpand(step.id)}
            onUpdate={(data) => debouncedUpdate(step.id, data)}
            onDelete={() => onDeleteStep(step.id)}
            onMoveUp={() => handleMoveStep(index, 'up')}
            onMoveDown={() => handleMoveStep(index, 'down')}
            canMoveUp={index > 0}
            canMoveDown={index < sortedSteps.length - 1}
            onError={onError}
            operations={operations}
            onAssignToOperation={onAssignToOperation}
          />
        ))
      )}
    </div>
  )
}
