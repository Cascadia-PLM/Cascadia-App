// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ChatPanel - Main AI chat sidebar component
 *
 * Uses TanStack AI's useChat hook for streaming chat functionality.
 */

import { fetchServerSentEvents, useChat } from '@tanstack/ai-react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { AlertCircle, History, Plus, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ChatInput } from './ChatInput'
import { ChatMessage } from './ChatMessage'
import { ChatDialog } from './dialogs/ChatDialog'
import { chatPanel_i18n_namespace } from './ChatPanel.i18n'
import type { ConfirmationResponse } from './ConfirmationCard'
import type { ConfirmationRequest } from './message-parts'

import type { ChatDialogDescriptor } from '@cascadia/commons/ai/dialogs'
import { Button } from '@/components/ui/Button'
import { ResizeHandle } from '@/components/ui/ResizeHandle'
import {
  CHAT_PANEL_MAX_WIDTH,
  CHAT_PANEL_MIN_WIDTH,
  useChatPanel,
} from '@/ai/chat-context'
import { useChatPage } from '@/ai/chat-page'
import { apiFetch } from '@/api/client'
import {
  aiSessionMessagesQuery,
  aiSessionsQuery,
  useInvalidateResources,
} from '@/query'
import { cn } from '@/utils'
import { common_i18n_namespace } from '@/i18n/common.i18n'
import i18n from '@/i18n/i18n'

/** What a confirmation card is about, for the message that answers it. */
function describeConfirmation(confirmation: ConfirmationRequest): string {
  const t = i18n.getFixedT(null, chatPanel_i18n_namespace)
  let name: unknown
  try {
    name = (JSON.parse(confirmation.toolArgs) as { name?: unknown }).name
  } catch {
    // Arguments that do not parse name nothing; the tool name still does.
  }
  return typeof name === 'string' && name
    ? t('subjectNamed', { tool: confirmation.toolName, name })
    : t('subjectGeneric', { tool: confirmation.toolName })
}

export function ChatPanel() {
  const { t } = useTranslation(chatPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const {
    isOpen,
    setIsOpen,
    currentSessionId,
    setCurrentSessionId,
    width,
    setWidth,
  } = useChatPanel()

  const navigate = useNavigate()
  // Declared before useChat: the client captures `onFinish` once, on the
  // first render, so anything that closure calls has to be stable.
  const invalidate = useInvalidateResources()
  const [showSessions, setShowSessions] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // The conversation list. Gated on the panel being open rather than
  // refetched every time it opens — reopening inside the cache window is
  // free, and the title a response generates arrives via `invalidate('ai')`.
  const { data: sessions = [], isLoading: loadingSessions } = useQuery(
    aiSessionsQuery(isOpen),
  )

  // The selected session's transcript, already in useChat's shape.
  const { data: sessionMessages } = useQuery(
    aiSessionMessagesQuery(currentSessionId),
  )

  // Handle navigation from AI chat navigation offers
  const handleNavigate = useCallback(
    (url: string) => {
      // Parse the URL to extract path and search params
      const [path = url, search] = url.split('?')
      navigate({
        to: path,
        search: search
          ? Object.fromEntries(new URLSearchParams(search))
          : undefined,
      })
    },
    [navigate],
  )

  // Use a ref to track the session ID for the connection function
  // This allows us to update the ID before sending without waiting for state
  const sessionIdRef = useRef<string | undefined>(currentSessionId)

  // Track chat mode ('chat' or 'search') for the current request
  const modeRef = useRef<'chat' | 'search'>('chat')

  // Track when we just created a session to avoid reloading messages
  const justCreatedSessionRef = useRef(false)

  // The session whose transcript is currently on screen, so hydration runs
  // once per session switch rather than on every arrival of query data.
  const hydratedSessionRef = useRef<string | undefined>(undefined)

  // Keep ref in sync with state changes
  useEffect(() => {
    sessionIdRef.current = currentSessionId
  }, [currentSessionId])

  // The page the panel is open on, sent with every turn so the assistant
  // knows what "this part" is and a new conversation takes the program the
  // user is working in. A ref for the same reason as the session id: the
  // connection reads it at send time, not at the render that built it.
  const page = useChatPage()
  const pageRef = useRef(page)
  useEffect(() => {
    pageRef.current = page
  }, [page])

  // The client's conversation id. One per mounted panel, not per session:
  // `useChat` rebuilds its client — and drops the transcript on screen — when
  // this changes, and the panel switches sessions by hydrating `setMessages`
  // instead. The server ignores it; it threads each request by the session
  // id that rides in the body.
  const [threadId] = useState(() => crypto.randomUUID())

  // TanStack AI chat hook
  const {
    messages,
    sendMessage: originalSendMessage,
    isLoading,
    error,
    stop,
    setMessages,
  } = useChat({
    connection: fetchServerSentEvents('/api/v1/ai/chat', () => ({
      body: {
        data: {
          sessionId: sessionIdRef.current, // Use ref for immediate access
          mode: modeRef.current,
          page: pageRef.current,
        },
      },
    })),
    threadId,
    onFinish: () => {
      // Reset mode back to chat after response completes
      modeRef.current = 'chat'
      // Restage the session list so the generated title appears
      void invalidate('ai')
    },
    onError: (err) => {
      console.error('Chat error:', err)
    },
  })

  // Shared helper: creates a session if needed, sets mode, then sends
  const sendWithMode = useCallback(
    async (message: string, mode: 'chat' | 'search') => {
      if (!sessionIdRef.current) {
        try {
          const result = await apiFetch<{
            data: { session: { id: string } }
          }>('/api/v1/ai/sessions', {
            method: 'POST',
            // The page scopes the new session: its program's AI settings
            // and budget are the ones this conversation spends.
            body: JSON.stringify({ page: pageRef.current }),
          })
          const newSessionId = result.data.session.id
          sessionIdRef.current = newSessionId
          justCreatedSessionRef.current = true
          setCurrentSessionId(newSessionId)
        } catch (err) {
          console.error('Failed to create session:', err)
        }
      }
      modeRef.current = mode
      // Claim this session for the live stream before the request goes out.
      // A transcript fetch may still be in flight from the switch that
      // selected it; without the stamp its response lands mid-stream and
      // hydration replaces the turn being sent.
      hydratedSessionRef.current = sessionIdRef.current
      originalSendMessage(message)
    },
    [originalSendMessage, setCurrentSessionId],
  )

  const sendMessage = useCallback(
    (message: string) => sendWithMode(message, 'chat'),
    [sendWithMode],
  )

  const sendSearch = useCallback(
    (message: string) => sendWithMode(message, 'search'),
    [sendWithMode],
  )

  // Track which confirmations have been responded to
  const [respondedConfirmations, setRespondedConfirmations] = useState<
    Map<string, ConfirmationResponse>
  >(new Map())

  // The dialog a "View results" / "Fill in details" button opened, if any.
  // One at a time: the modal covers the panel, so a second cannot be opened
  // while the first is up.
  const [openDialog, setOpenDialog] = useState<ChatDialogDescriptor | null>(
    null,
  )
  const closeDialog = useCallback(() => setOpenDialog(null), [])

  // Confirm and Cancel answer the server first, then tell the model.
  //
  // The message alone used to be the whole confirmation: the model read "yes"
  // and repeated the call with a token it had held all along, so nothing
  // proved a person had clicked. Now the token only works once this request
  // has approved it, and the request carries the user's session — the one
  // thing a tool call cannot produce. The chat message that follows is just
  // how the model learns it may go ahead.
  const answerConfirmation = useCallback(
    async (confirmation: ConfirmationRequest, approved: boolean) => {
      const mark = (response: ConfirmationResponse) =>
        setRespondedConfirmations((prev) =>
          new Map(prev).set(confirmation.toolCallId, response),
        )

      if (confirmation.confirmationToken) {
        try {
          await apiFetch('/api/v1/ai/confirmations/respond', {
            method: 'POST',
            body: JSON.stringify({
              confirmationToken: confirmation.confirmationToken,
              approved,
            }),
          })
        } catch {
          // A cancel the server no longer knows about is still a cancel. An
          // approval it refused approved nothing: say so, and do not tell
          // the model to proceed with a token that will not redeem.
          if (approved) {
            mark('expired')
            return
          }
        }
      }

      mark(approved ? 'confirmed' : 'cancelled')
      // Name the operation, so two cards answered in a row are not two
      // indistinguishable "yes" messages.
      const subject = describeConfirmation(confirmation)
      void sendMessage(
        approved
          ? t('approvedMessage', { subject })
          : t('cancelledMessage', { subject }),
      )
    },
    [sendMessage, t],
  )

  const handleConfirm = useCallback(
    (confirmation: ConfirmationRequest) =>
      void answerConfirmation(confirmation, true),
    [answerConfirmation],
  )

  const handleCancel = useCallback(
    (confirmation: ConfirmationRequest) =>
      void answerConfirmation(confirmation, false),
    [answerConfirmation],
  )

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // Hand the selected session's transcript to useChat.
  //
  // Deliberately once per session rather than on every arrival of query
  // data: a finished response invalidates 'ai', and re-hydrating from the
  // persisted history there would drop the confirmation cards, which only
  // ever exist in the streamed messages (persisted tool results do come
  // back — see aiSessionMessagesQuery — but a write preview is not restored).
  useEffect(() => {
    if (!currentSessionId) {
      hydratedSessionRef.current = undefined
      setMessages([])
      return
    }
    // A session we just created is already on screen as a live stream.
    if (justCreatedSessionRef.current) {
      justCreatedSessionRef.current = false
      hydratedSessionRef.current = currentSessionId
      return
    }
    if (hydratedSessionRef.current === currentSessionId) return
    if (!sessionMessages) return
    hydratedSessionRef.current = currentSessionId
    setMessages(sessionMessages)
  }, [currentSessionId, sessionMessages, setMessages])

  const handleNewSession = () => {
    sessionIdRef.current = undefined // Clear ref as well
    setCurrentSessionId(undefined)
    setMessages([])
    setShowSessions(false)
  }

  const handleSelectSession = (sessionId: string) => {
    sessionIdRef.current = sessionId // Update ref for immediate use
    setCurrentSessionId(sessionId)
    setShowSessions(false)
  }

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await apiFetch(`/api/v1/ai/sessions/${sessionId}`, { method: 'DELETE' })
      if (sessionId === currentSessionId) {
        handleNewSession()
      }
      await invalidate('ai')
    } catch (err) {
      console.error('Failed to delete session:', err)
    }
  }

  return (
    <aside
      className={cn(
        'fixed right-0 top-0 z-50 h-full',
        'flex flex-col',
        'bg-surface',
        'shadow-lg',
        'transition-all duration-300 ease-in-out',
        // Hide content when collapsed
        !isOpen && 'overflow-hidden',
      )}
      style={{ width: isOpen ? width : 0 }}
    >
      {/* Resize handle on left edge */}
      {isOpen && (
        <ResizeHandle
          side="left"
          currentWidth={width}
          onResize={setWidth}
          minWidth={CHAT_PANEL_MIN_WIDTH}
          maxWidth={CHAT_PANEL_MAX_WIDTH}
        />
      )}
      {/* Header - h-12 matches main app header */}
      <div className="flex items-center justify-between border-b border-border-strong px-4 h-12">
        <div className="flex items-center gap-2">
          <h2 className="font-semibold text-fg">{t('title')}</h2>
          {isLoading && (
            <span className="text-xs text-accent-fg">{t('thinking')}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setShowSessions(!showSessions)}
            className="h-8 w-8"
            aria-label={t('viewHistory')}
          >
            <History className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={handleNewSession}
            className="h-8 w-8"
            aria-label={t('newConversation')}
          >
            <Plus className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsOpen(false)}
            className="h-8 w-8"
            aria-label={tc('close')}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Sessions list overlay */}
      {showSessions && (
        <div className="absolute inset-0 top-12 z-10 bg-surface flex flex-col">
          <div className="p-4 border-b border-border-strong">
            <h3 className="font-medium text-fg">{t('conversationHistory')}</h3>
          </div>
          <div className="flex-1 overflow-y-auto">
            {loadingSessions ? (
              <div className="p-4 text-center text-fg-muted">
                {tc('loadingEllipsis')}
              </div>
            ) : sessions.length === 0 ? (
              <div className="p-4 text-center text-fg-muted">
                {t('noConversations')}
              </div>
            ) : (
              <div className="divide-y divide-border">
                {sessions.map((session) => (
                  <div
                    key={session.id}
                    className={cn(
                      'flex items-center justify-between p-3 cursor-pointer',
                      'hover:bg-surface-muted',
                      session.id === currentSessionId && 'bg-accent-soft',
                    )}
                    onClick={() => handleSelectSession(session.id)}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-fg truncate">
                        {session.title || t('newConversation')}
                      </p>
                      <p className="text-xs text-fg-muted">
                        {new Date(session.updatedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <Button
                      aria-label={tc('remove')}
                      variant="ghost"
                      size="icon"
                      onClick={(e) => {
                        e.stopPropagation()
                        handleDeleteSession(session.id)
                      }}
                      className="h-6 w-6 text-fg-subtle hover:text-danger-fg"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="p-2 border-t border-border-strong">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setShowSessions(false)}
            >
              {tc('close')}
            </Button>
          </div>
        </div>
      )}

      {/* Messages */}
      <div
        role="log"
        aria-label={t('conversationAria')}
        tabIndex={0}
        className="flex-1 overflow-y-auto px-2 py-4 space-y-4"
      >
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <div className="w-16 h-16 mb-4 rounded-full bg-accent-soft flex items-center justify-center">
              <span className="text-2xl">🤖</span>
            </div>
            <h3 className="font-medium text-fg">{t('howCanIHelp')}</h3>
            <p className="mt-1 text-sm text-fg-muted max-w-xs">
              {t('helpDescription')}
            </p>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatMessage
              key={msg.id}
              role={msg.role}
              parts={msg.parts}
              isStreaming={isLoading && msg === messages[messages.length - 1]}
              onNavigate={handleNavigate}
              onConfirm={handleConfirm}
              onCancel={handleCancel}
              onOpenDialog={setOpenDialog}
              confirmationsDisabled={isLoading}
              respondedConfirmations={respondedConfirmations}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* The modal behind a dialog button. Portaled, so it sits above the
          panel wherever this is rendered. */}
      <ChatDialog
        descriptor={openDialog}
        onClose={closeDialog}
        onNavigate={handleNavigate}
        onSendMessage={sendMessage}
      />

      {/* Error display */}
      {error && (
        <div className="mx-2 mb-2 p-3 rounded-lg bg-danger-soft text-danger-fg text-sm flex items-center gap-2">
          <AlertCircle className="h-4 w-4 flex-shrink-0" />
          <span>{error.message || tc('errorOccurred')}</span>
        </div>
      )}

      {/* Input */}
      <div className="border-t border-border-strong px-2 py-4">
        <ChatInput
          onSend={sendMessage}
          onSearch={sendSearch}
          onStop={stop}
          isLoading={isLoading}
        />
      </div>
    </aside>
  )
}
