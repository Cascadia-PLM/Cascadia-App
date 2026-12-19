// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ActivityFeed - Scrolling feed of design engine events
 *
 * Renders StageEvents as a timeline: LLM text as markdown,
 * tool calls/results as compact cards, clarifications as input forms,
 * and user messages as distinct entries.
 *
 * Includes a pinned input bar at the bottom for sending free-form guidance.
 */

import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle,
  Pause,
  Send,
  User,
  Wrench,
} from 'lucide-react'
import { ClarificationPrompt } from './ClarificationPrompt'
import type { DesignSessionStage, StageEvent } from '@/design-engine/types'
import { readOnlyMarkdownLinkComponents } from '@/markdown/read-only-link-components'
import { toAppRelativeUrl } from '@/markdown/url-transform'
import { cn } from '@/utils'

interface ActivityFeedProps {
  events: Array<StageEvent>
  isStreaming: boolean
  onAnswer?: (questionId: string, answer: string) => void
  onSendMessage?: (message: string) => void
  currentStage?: DesignSessionStage
  /** Caption for the pending clarification (matched by questionId) */
  clarificationContext?: { questionId: string; label: string }
  className?: string
}

export function ActivityFeed({
  events,
  isStreaming,
  onAnswer,
  onSendMessage,
  currentStage,
  clarificationContext,
  className,
}: ActivityFeedProps) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const [messageInput, setMessageInput] = useState('')

  // Auto-scroll to bottom on new events
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [events.length])

  const handleSendMessage = () => {
    const trimmed = messageInput.trim()
    if (!trimmed || !onSendMessage) return
    onSendMessage(trimmed)
    setMessageInput('')
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSendMessage()
    }
  }

  // Requirements/BOM drafting support mid-stream steering: guidance sent
  // while streaming is queued and picked up by the running generation.
  const supportsSteering =
    currentStage === 'requirements_drafting' || currentStage === 'bom_drafting'

  // Show input when in a drafting or review stage; while streaming, only for
  // stages that can be steered mid-generation.
  const showInput =
    onSendMessage &&
    currentStage &&
    (currentStage === 'toolset_establishment' ||
      currentStage === 'requirements_drafting' ||
      currentStage === 'requirements_review' ||
      currentStage === 'bom_drafting' ||
      currentStage === 'bom_review') &&
    (!isStreaming || supportsSteering)

  // Build the render list from the raw event stream.
  //
  // - Consecutive llm_text events are merged into one markdown block
  //   (artifact_update events don't render and don't break a text group).
  // - A tool_call and its matching tool_result are collapsed into a single
  //   `tool_activity` card that flips from pending → completed, rather than
  //   rendering two near-identical cards (which reads as the tool being
  //   reported twice).
  type RenderedEvent =
    | StageEvent
    | { type: 'llm_text_group'; text: string }
    | { type: 'tool_activity'; toolName: string; completed: boolean }

  const renderedEvents: Array<{ key: string; event: RenderedEvent }> = []

  let textBuffer = ''
  let textGroupStart = -1

  const flushText = () => {
    if (textBuffer) {
      renderedEvents.push({
        key: `text-${textGroupStart}`,
        event: { type: 'llm_text_group', text: textBuffer },
      })
      textBuffer = ''
      textGroupStart = -1
    }
  }

  // The newest event, when it is a progress note, is what the stage is doing
  // right now.
  const newest = events[events.length - 1]
  const progressText = newest?.type === 'progress' ? newest.text : undefined

  for (let i = 0; i < events.length; i++) {
    const event = events[i]
    if (!event) continue

    if (event.type === 'llm_text') {
      if (textGroupStart === -1) textGroupStart = i
      textBuffer += event.text
      continue
    }

    // artifact_update events don't render and shouldn't split text groups.
    if (event.type === 'artifact_update') continue
    // Neither does a progress note: it is shown on the status line below.
    if (event.type === 'progress') continue

    // Any other event is visible — flush any pending text first.
    flushText()

    if (event.type === 'tool_call') {
      renderedEvents.push({
        key: `event-${i}`,
        event: {
          type: 'tool_activity',
          toolName: event.toolName,
          completed: false,
        },
      })
    } else if (event.type === 'tool_result') {
      // Mark the most recent unfinished call of the same tool as completed.
      let paired = false
      for (let j = renderedEvents.length - 1; j >= 0; j--) {
        const candidate = renderedEvents[j]?.event
        if (
          candidate &&
          candidate.type === 'tool_activity' &&
          candidate.toolName === event.toolName &&
          !candidate.completed
        ) {
          candidate.completed = true
          paired = true
          break
        }
      }
      if (!paired) {
        // Result without a preceding call (e.g. hydrated history) — show it
        // as an already-completed activity on its own.
        renderedEvents.push({
          key: `event-${i}`,
          event: {
            type: 'tool_activity',
            toolName: event.toolName,
            completed: true,
          },
        })
      }
    } else {
      renderedEvents.push({ key: `event-${i}`, event })
    }
  }

  flushText()

  return (
    <div className={cn('flex flex-col overflow-hidden', className)}>
      {/* Scrollable event list */}
      <div className="flex-1 flex flex-col gap-3 overflow-y-auto p-4">
        {renderedEvents.length === 0 && !isStreaming && (
          <div className="text-center text-sm text-fg-subtle py-8">
            Activity will appear here when a stage starts
          </div>
        )}

        {renderedEvents.map(({ key, event }) => {
          if (event.type === 'llm_text_group') {
            return (
              <div key={key} className="flex gap-2">
                <Bot className="h-4 w-4 mt-1 text-fg-subtle flex-shrink-0" />
                <div className="text-sm text-fg-secondary prose prose-sm dark:prose-invert max-w-none">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    urlTransform={toAppRelativeUrl}
                    components={readOnlyMarkdownLinkComponents}
                  >
                    {event.text.replace(/(?<=[.!?])\s+(?=[A-Z])/g, '  \n')}
                  </ReactMarkdown>
                </div>
              </div>
            )
          }

          if (event.type === 'user_message') {
            return (
              <div key={key} className="flex gap-2 justify-end">
                <div className="text-sm text-fg-secondary bg-accent-soft rounded-lg px-3 py-2 max-w-[80%]">
                  {event.text}
                </div>
                <User className="h-4 w-4 mt-1 text-accent-fg flex-shrink-0" />
              </div>
            )
          }

          if (event.type === 'stage_change') {
            return (
              <div
                key={key}
                className="flex items-center gap-2 text-xs text-accent-fg font-medium py-1"
              >
                <ArrowRight className="h-3 w-3" />
                Stage: {event.stage.replace(/_/g, ' ')}
              </div>
            )
          }

          if (event.type === 'tool_activity') {
            return (
              <div
                key={key}
                className="flex items-center gap-2 text-xs text-fg-muted bg-surface-muted rounded px-2 py-1"
              >
                {event.completed ? (
                  <CheckCircle className="h-3 w-3 text-success-fg" />
                ) : (
                  <Wrench className="h-3 w-3 animate-pulse" />
                )}
                <span className="font-mono">{event.toolName}</span>
                {event.completed && (
                  <span className="text-fg-subtle">completed</span>
                )}
              </div>
            )
          }

          if (event.type === 'clarification_needed') {
            return (
              <ClarificationPrompt
                key={key}
                questionId={event.questionId}
                question={event.question}
                options={event.options}
                multiSelect={event.multiSelect}
                contextLabel={
                  clarificationContext?.questionId === event.questionId
                    ? clarificationContext.label
                    : undefined
                }
                onAnswer={onAnswer}
              />
            )
          }

          if (event.type === 'stage_complete') {
            return (
              <div
                key={key}
                className="flex items-center gap-2 text-xs text-success-fg font-medium bg-success-soft rounded px-3 py-2"
              >
                <CheckCircle className="h-4 w-4" />
                {event.summary}
              </div>
            )
          }

          if (event.type === 'error') {
            return (
              <div
                key={key}
                className="flex items-center gap-2 text-xs text-danger-fg bg-danger-soft rounded px-3 py-2"
              >
                <AlertCircle className="h-4 w-4" />
                {event.message}
              </div>
            )
          }

          if (event.type === 'paused') {
            return (
              <div
                key={key}
                className="flex items-center gap-2 text-xs text-warning-fg bg-warning-soft rounded px-3 py-2"
              >
                <Pause className="h-4 w-4" />
                {event.reason}
              </div>
            )
          }

          return null
        })}

        {isStreaming && (
          <div className="flex items-center gap-2 text-xs text-fg-subtle">
            <span className="inline-block w-1 h-4 bg-accent animate-pulse" />
            {progressText ?? 'Processing...'}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Pinned input bar */}
      {showInput && (
        <div className="border-t border-border p-3 flex gap-2">
          <input
            type="text"
            value={messageInput}
            onChange={(e) => setMessageInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isStreaming
                ? 'Steer the AI mid-generation...'
                : 'Send guidance to the AI...'
            }
            className="flex-1 text-sm rounded-md border border-border-strong bg-surface px-3 py-1.5 text-fg-secondary placeholder:text-fg-subtle focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
          />
          <button
            type="button"
            aria-label="Send message"
            onClick={handleSendMessage}
            disabled={!messageInput.trim()}
            className="rounded-md bg-accent hover:bg-accent-hover disabled:bg-surface-stronger p-1.5 text-white transition-colors"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  )
}
