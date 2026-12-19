// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * NewVariantDialog — start a new design from a finished one.
 *
 * One sentence saying what is different. The variant session opens with the
 * finished design's requirements, BOM and geometry, carries the change
 * through each stage, and shares every part the change leaves alone with the
 * design it came from.
 */

import { useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { GitBranchPlus, Loader2 } from 'lucide-react'
import { apiFetch } from '@/api/client'
import { useResourceMutation } from '@/query'
import { Button } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog'

interface NewVariantDialogProps {
  sessionId: string
  /** The finished design's name, for the dialog's wording. */
  designName?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface VariantResponse {
  data?: { session?: { workspaceUrl?: string } }
}

export function NewVariantDialog({
  sessionId,
  designName,
  open,
  onOpenChange,
}: NewVariantDialogProps) {
  const navigate = useNavigate()
  const [changeBrief, setChangeBrief] = useState('')

  const derive = useResourceMutation<VariantResponse, Error, string>({
    mutationFn: (brief) =>
      apiFetch<VariantResponse>(
        `/api/v1/design-engine/sessions/${sessionId}/variant`,
        { method: 'POST', body: JSON.stringify({ changeBrief: brief }) },
      ),
    invalidates: ['design-engine'],
    onSuccess: (result) => {
      onOpenChange(false)
      setChangeBrief('')
      const url = result.data?.session?.workspaceUrl
      if (url) navigate({ to: url })
    },
  })

  const brief = changeBrief.trim()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <GitBranchPlus className="h-5 w-5" />
            New variant
          </DialogTitle>
          <DialogDescription>
            Start a new design based on{' '}
            <span className="font-medium">{designName ?? 'this design'}</span>.
            Say what is different; everything else carries over, and parts the
            change does not touch are shared between the two designs.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2 py-2">
          <Textarea
            value={changeBrief}
            onChange={(event) => setChangeBrief(event.target.value)}
            placeholder="e.g. Make it electric"
            rows={4}
            autoFocus
            aria-label="What is different about the variant"
          />
          {derive.error && (
            <p className="text-sm text-danger-fg" role="alert">
              {derive.error.message}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            disabled={derive.isPending}
          >
            Cancel
          </Button>
          <Button
            onClick={() => derive.mutate(brief)}
            disabled={brief.length === 0 || derive.isPending}
          >
            {derive.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Start variant
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
