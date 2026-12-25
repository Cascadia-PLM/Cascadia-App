# AI Assistant

## Overview

Cascadia includes an LLM-powered AI chatbot that helps users navigate, query, and modify PLM data through natural language. The assistant understands the PLM schema, respects user permissions, and can perform both read-only queries and write operations on the user's behalf.

The AI assistant is built on [TanStack AI](https://tanstack.com/ai), providing provider-agnostic LLM integration with streaming responses, type-safe tool definitions, and seamless integration with the Hono API server.

**Key capabilities:**

- Search for parts, documents, change orders, requirements, and tasks
- Inspect item details, BOMs, and where-used relationships
- Analyze change impact with risk assessment
- Create and update items, manage relationships, transition workflow states
- Create Engineering Change Orders (ECOs) with automatic branch setup
- Launch collaborative design sessions from the chat
- Navigate users to item pages with clickable buttons

All actions are permission-bounded and audit-logged.

---

## Chat Panel UI

The AI assistant appears as a slide-out panel on the right side of the screen.

### Opening the Panel

A tab-shaped button sits on the right edge of the viewport, vertically centered. Clicking it slides the chat panel into view. The button disappears while the panel is open.

- **Component**: `ChatPanelButton` (`cascadia-web/src/components/ai/ChatPanelButton.tsx`)
- **State management**: `ChatPanelProvider` context (`cascadia-web/src/ai/chat-context.tsx`)
- **Keyboard shortcut**: None by default (toggle via the button)

### Panel Layout

The panel has four sections:

1. **Header** -- Title ("Cascadia Chat"), loading indicator, and action buttons (History, New Conversation, Close)
2. **Messages area** -- Scrollable message list with auto-scroll on new content
3. **Error display** -- Inline error banner when requests fail
4. **Input area** -- Auto-resizing textarea with Send and Search buttons

### Resizing

The panel is resizable by dragging the left edge. Width is persisted to `localStorage` and restored on next visit.

| Property      | Value |
| ------------- | ----- |
| Default width | 400px |
| Minimum width | 300px |
| Maximum width | 700px |

### Message Rendering

- **User messages**: Displayed as plain text in a cyan bubble, right-aligned
- **Assistant messages**: Rendered as Markdown using `react-markdown` with `remark-gfm`, left-aligned in a slate bubble. Supports headings, lists, tables, code blocks, links, and blockquotes.
- **Tool calls**: Shown as small monospace labels below the message text (e.g., `search_items`, `get_bom`). A "Running..." indicator appears while the tool is executing.
- **Navigation offers**: Rendered as clickable buttons below the message (e.g., "View P-1001"). Internal links navigate within the app; external links open in a new tab.
- **Design workspace offers**: Rendered as a "Open Design Workspace" button that navigates to the collaborative design workspace.
- **Dialog buttons**: Any tool result carrying a `dialog` descriptor renders a button ("View all 312 results", "View BOM graph", "Fill in details", "See suggested actions") that opens a modal. See [Chat Dialogs](#chat-dialogs).
- **System messages**: Hidden from the UI.
- **Streaming**: A pulsing cursor animation appears at the end of the assistant's message while content is still streaming.

### Two Input Modes

The `ChatInput` component provides two ways to send messages:

| Mode       | Trigger                     | Behavior                                                                          |
| ---------- | --------------------------- | --------------------------------------------------------------------------------- |
| **Chat**   | Enter key or Send button    | Full conversational mode with all tools (read + write)                            |
| **Search** | Ctrl+Enter or Search button | Lightweight search mode -- uses a concise prompt and only search/navigation tools |

### Page Awareness

The assistant knows which page the panel is open on. `useChatPage` (`cascadia-web/src/ai/chat-page.ts`) reads the deepest route match and sends the ids it names with every turn: the item on an item detail page (any registered type, including pages nested under one), the design on a design page, the program on a program page, and the `designId` / `programId` filter of a list page. Only ids travel; `resolveChatPage` (`cascadia-api/src/ai/page-context.ts`) checks each against what the user can reach, reads the names itself, and derives the design from the item and the program from the design rather than trusting the pairing it was sent. A page that does not resolve is dropped, never an error.

Two things follow from it:

- **Every turn** carries a `## Current Page` block as a second system prompt (`KnowledgeService.buildPagePrompt`), so "what uses this part?" needs no search and a create defaults to the design in view. It is separate from the main prompt so that navigating does not invalidate the cached prefix, and its names are rendered as inert inline code like the rest of Current Context.
- **A new conversation** takes the page's program and design as its session scope, which is what selects per-program AI settings and the per-program token budget (see [Configuration Priority](#configuration-priority)). A conversation continued from another page keeps the scope it started with — the page then only informs the prompt.

---

## Chat Dialogs

A chat message is the wrong place for three hundred search hits, a BOM graph, or a form. When a tool has more to show than a message holds, it stores the payload as a **dialog** and puts only a small descriptor — `{ id, kind, title, label, summary }` — in its result. The model reads the descriptor and knows a button exists; the chat panel renders the button under the message; the payload is fetched only when the button is clicked. The model never carries the payload through its context, and because the row outlives the stream, a reopened conversation can still open its dialogs.

| Kind        | Built by                                                         | Opens                                                                                                                                                      |
| ----------- | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data-grid` | `search_items`, `search_programs`, `search_designs` (6+ matches) | The full result set (up to 500 rows) in the standard `DataGrid` — search, sort, per-column filters, CSV export; link cells navigate                        |
| `graph`     | `get_bom`, `get_where_used`, `analyze_change_impact` (2+ nodes)  | A React Flow graph laid out with dagre, the item in question highlighted, with a Table tab holding the same data                                           |
| `form`      | The model, via `request_user_input`                              | A form built from the model's field list; submitting sends the answers back into the chat as the user's next message                                       |
| `actions`   | The model, via `suggest_actions`                                 | Suggested next steps — each sends a chat message on the user's behalf or opens an app page — plus optional input boxes (a link to create a tool from, say) |

### How a result becomes a dialog

- When a chat panel is listening — the tool context the chat route builds carries a `sessionId` and `surface: 'chat' | 'search'` — the read tools fetch up to the dialog cap in one query, hand the model only the `limit` it asked for, and store the rest. Anywhere else the tools behave exactly as before: the MCP surface has no session, and the design engine passes a chat session id purely for audit attribution and never sets a surface.
- `presentDialog()` in `cascadia-api/src/ai/dialogs/DialogService.ts` is the one seam: it returns `undefined` unless a panel is listening, so a tool never has to know who called it.
- Payload builders live in `cascadia-api/src/ai/dialogs/builders.ts`; the shared types and schemas (client-safe, zod only) in `cascadia-commons/src/ai/dialogs.ts`.
- Rows live in `ai_chat_dialogs`, owned by the session (cascade-deleted with it) and by the user. `GET /api/v1/ai/dialogs/:id` answers only to that user; any other caller gets the same 404 a missing id gets.
- The system prompt tells the model what a `dialog` field means: summarise the top few results and point the user to the button rather than pasting the list.

### Model-authored dialogs

`request_user_input` and `suggest_actions` are chat-only tools — never listed over MCP, and not part of search mode. Their inputs are validated against the stored payload schema inside the handler (TanStack AI does not validate tool arguments), so what the model may send and what the browser will render are one definition. An action's `href` must be an app-relative path — the same rule as `toAppRelativeUrl`, the markdown egress gate — and anything else is rejected before it is stored.

A submitted form arrives as the user's next message, one field per line:

```
Submitted form "New Part":
- Name: Motor bracket
- Part type: Manufacture
- Design: Widget Prototype (PC-PROTO) (id: 6f1c…)
Left blank: Description
```

The model then calls the write tool with those values; the write tool's own confirmation card still applies, because the server-issued token is what proves the preview happened.

### In the panel

`ChatMessage` extracts dialog descriptors from tool results (`cascadia-web/src/components/ai/message-parts.ts`, which also does the matching for navigation offers and confirmation cards) and renders a button per dialog. `ChatPanel` hosts one `ChatDialog` modal at a time. Grids and graphs get a near-full-viewport shell; forms and actions the standard centred one. Navigation from inside a dialog closes it first. Forms and action inputs send their message through the same `sendMessage` the input box uses, so the answer lands in the transcript like anything the user typed.

---

## Session Persistence

Chat conversations are saved to the database so users can resume them later.

### Database Schema

Three tables support AI chat persistence (defined in `cascadia-api/src/db/schema/ai.ts`):

**`ai_chat_sessions`** -- One row per conversation.

| Column       | Type         | Description                            |
| ------------ | ------------ | -------------------------------------- |
| `id`         | UUID         | Primary key                            |
| `user_id`    | UUID         | Session owner (FK to `users`)          |
| `program_id` | UUID         | Optional program context               |
| `design_id`  | UUID         | Optional design context                |
| `title`      | VARCHAR(255) | Auto-generated from first user message |
| `created_at` | TIMESTAMP    | When the session started               |
| `updated_at` | TIMESTAMP    | Last message timestamp                 |

**`ai_chat_messages`** -- Message history within a session.

| Column         | Type         | Description                              |
| -------------- | ------------ | ---------------------------------------- |
| `id`           | UUID         | Primary key                              |
| `session_id`   | UUID         | Parent session (FK, CASCADE delete)      |
| `role`         | VARCHAR(20)  | `system`, `user`, `assistant`, or `tool` |
| `content`      | TEXT         | Message content                          |
| `tool_calls`   | JSONB        | Tool calls made by the assistant         |
| `tool_call_id` | VARCHAR(100) | Tool response reference                  |
| `tool_name`    | VARCHAR(100) | Which tool was called                    |
| `created_at`   | TIMESTAMP    | Message timestamp                        |

### Session Lifecycle

1. **Auto-creation**: A session is created on the first message if none exists. The UI calls `POST /api/v1/ai/sessions` before sending the first message.
2. **Title generation**: The `SessionService` auto-generates a title from the first user message. It extracts the first sentence (up to 50 characters) or truncates at a word boundary.
3. **Message persistence**: Each user message is saved before sending to the LLM. The assistant's response is saved after the stream completes.
4. **History loading**: When switching sessions, the UI fetches message history via `GET /api/v1/ai/sessions/:id/messages` and reconstructs the message list. Tool calls and their results are restored as message parts, so navigation and dialog buttons come back with the conversation; write-tool confirmation previews are the one result left out, since their tokens expired minutes after they were minted.
5. **Ownership**: Sessions are scoped to the creating user. The `verifySessionOwnership` check prevents accessing other users' sessions.
6. **Cleanup**: `SessionService.cleanupOldSessions()` retains the 50 most recent sessions per user. Messages cascade-delete with their session.

### Session History UI

Clicking the History button in the panel header opens a full-panel overlay listing all past conversations, sorted by most recently updated. Each entry shows the title and date. Users can select a session to resume it or delete sessions they no longer need.

---

## Read-Only PLM Tools

Read tools let the AI query PLM data without modifying anything. They are used freely -- no confirmation is required.

### search_items

Search for items by type, text query, lifecycle state, or design.

| Parameter  | Type   | Description                                                         |
| ---------- | ------ | ------------------------------------------------------------------- |
| `itemType` | enum   | `Part`, `Document`, `ChangeOrder`, `Requirement`, `Task` (optional) |
| `query`    | string | Text search across item number and name                             |
| `state`    | string | Filter by lifecycle state (e.g., `Draft`, `Released`)               |
| `designId` | string | Design ID or code to scope the search                               |
| `limit`    | number | Max results (1-50, default 20)                                      |

Returns an array of matching items with `id`, `itemNumber`, `name`, `revision`, `state`, `itemType`, and `designId`.

### get_item_details

Get complete details for a specific item by ID or item number.

| Parameter    | Type   | Description                                             |
| ------------ | ------ | ------------------------------------------------------- |
| `id`         | string | Item UUID                                               |
| `itemNumber` | string | Item number (e.g., `P-1001`)                            |
| `revision`   | string | Revision letter (optional, defaults to current)         |
| `designId`   | string | Design ID or code the item number belongs to (optional) |

Returns all item fields including type-specific data (e.g., `material`, `cost` for Parts), plus
`designCode`, `designName` and `designType` naming the design the item lives in.

**Item numbers are not unique.** Creating an MBOM copies an engineering design's items into a
manufacturing design with their numbers unchanged, and a usage repeats its definition's number in
every design that uses it -- so a lookup by number alone can match several items. Pass `designId`
when you know which design you mean. Without one the engineering item wins over its manufacturing
copy, released lineage wins over drafts, and the runners-up come back in `otherMatches` (id,
itemNumber, name, revision, state, itemType, and the design's id, code, name and type) so the
assistant can ask rather than answer from the wrong row. Lookups by number see only the designs
the user can access, the same way `search_items` does.

### get_bom

Get the Bill of Materials for a part.

| Parameter | Type   | Description                          |
| --------- | ------ | ------------------------------------ |
| `itemId`  | string | Parent part UUID                     |
| `depth`   | number | Levels to traverse (1-10, default 1) |

Returns child components with `quantity`, `findNumber`, `referenceDesignator`, and nested children if `depth > 1`.

### get_where_used

Reverse BOM query -- find all parent assemblies that use an item.

| Parameter  | Type   | Description                      |
| ---------- | ------ | -------------------------------- |
| `itemId`   | string | Item UUID                        |
| `maxDepth` | number | Max levels up (1-15, default 15) |

Returns parent assemblies with depth information and cross-design references. Assemblies in designs the user cannot open are left out, and `hasRestricted` says that there are some, never how many.

### analyze_change_impact

Analyze the impact of changing a specific item.

| Parameter               | Type    | Description                                                |
| ----------------------- | ------- | ---------------------------------------------------------- |
| `itemId`                | string  | Item UUID                                                  |
| `includeDocuments`      | boolean | Include related documents (default true)                   |
| `includeRelatedChanges` | boolean | Find other active ECOs affecting same items (default true) |

Returns affected assemblies, related documents, related change orders, and a risk assessment with severity levels (`low`, `medium`, `high`, `critical`). The affected assemblies are those `get_where_used` would list for the user, with the same `hasRestricted`, and the counts and the risk are derived from them.

### offer_navigation

Offer a clickable navigation button to the user. Used after answering questions to provide quick access to the item being discussed.

| Parameter    | Type   | Description                                                                           |
| ------------ | ------ | ------------------------------------------------------------------------------------- |
| `itemId`     | string | Entity UUID                                                                           |
| `itemNumber` | string | Display number (e.g., `P-1001`, `ECO-0001`)                                           |
| `itemType`   | enum   | `Part`, `Document`, `ChangeOrder`, `Requirement`, `Task`, `Design`, `Program`         |
| `tab`        | enum   | Optional tab to open (`details`, `relationships`, `history`, `bom`, `affected-items`) |
| `label`      | string | Custom button label (defaults to "View {itemNumber}")                                 |

### search_programs

Search programs by name, code, customer, or status. Results are scoped to programs the user has access to.

### search_designs

Search designs by name, code, type, or program. Accepts program ID or code for filtering; a program the user is not a member of has no results. Excludes archived designs by default.

### get_suspect_links

List the trace links in a design or on one item, with their suspect state. A trace link (`SATISFIES`, `ALLOCATED_TO`, `VERIFIED_BY`, `VALIDATES`) is a claim one item version makes about another, and it is **suspect** once either end has revised since someone last affirmed it -- see [Suspect links](versioning.md#suspect-links-affirmed-trace-claims).

| Parameter          | Type    | Description                                                      |
| ------------------ | ------- | ---------------------------------------------------------------- |
| `designId`         | string  | Design ID or code (one of `designId` or `itemId` is required)    |
| `itemId`           | string  | One item -- a requirement, part, software, document or test case |
| `relationshipType` | enum    | One of the four trace types; all of them when omitted            |
| `includeAffirmed`  | boolean | Also list the links that are not suspect (default false)         |
| `limit`            | number  | Max results (1-200, default 50)                                  |

Returns each link with both ends (the target resolved to its current row), `suspect`, `suspectReasons` (`source_revised`, `target_revised`), and who last affirmed it. Reads the same way the trace panels do, so it agrees with them to the row; a design's listing covers its released items only.

---

## Write Tools

Write tools modify PLM data. Every write operation goes through a confirmation flow before executing.

### create_item

Create a new item of any registered type except ChangeOrder (which has its own tool).

| Parameter         | Type   | Description                                                                                            |
| ----------------- | ------ | ------------------------------------------------------------------------------------------------------ |
| `itemType`        | enum   | Every registered item type except `ChangeOrder` — derived from `ITEM_TYPE_DEFINITIONS`                 |
| `name`            | string | Item name                                                                                              |
| `designId`        | string | Design ID or code (required for Part/Document/Requirement)                                             |
| `changeOrderId`   | string | ECO for post-release designs                                                                           |
| `partType`        | enum   | `Manufacture`, `Purchase`, `Software`, `Phantom` (Parts only)                                          |
| `material`        | string | Material specification (Parts only)                                                                    |
| `priority`        | enum   | `Low`, `Medium`, `High`, `Critical` (Tasks only)                                                       |
| `requirementType` | enum   | `Functional`, `Non-Functional`, `Performance`, `Security`, `Usability`, `Business` (Requirements only) |

The enum values above are not maintained by hand: each one is the Zod enum
exported by the item type that validates the write (`partTypeSchema`,
`taskPrioritySchema`, `requirementTypeSchema`), reused directly in the tool
schema. A tool must never advertise a value its item type rejects — the write
then fails deep inside `ItemService` and the model has no way to tell which
argument was wrong.

If the target design has released items and no `changeOrderId` is provided, the tool suggests creating an ECO first rather than failing silently.

### update_item

Update an existing item's properties (name, description, material, cost, weight, etc.). Released items on main branch require an ECO checkout first. An item that an open ECO has a version of is refused with an error that names that ECO, where the change belongs.

### create_relationship

Create BOM, Document, or Affects relationships between items. Validates relationship type compatibility (e.g., BOM requires Part-to-Part). Includes validation against circular references.

### transition_item_state

Transition items or ECOs through workflow states. For ECOs, uses `ChangeOrderService.transitionWorkflow()` which handles the full ECO lifecycle including branch merging on approval. For regular items, updates the state directly.

### create_change_order

Create a new Engineering Change Order. Change types come from
`changeOrderTypeSchema` (ECO, ECN, Deviation, MCO, XCO). On creation:

1. Creates the change order item in Draft state
2. Auto-starts the workflow
3. Adds specified designs (creating ECO branches)
4. Adds specified affected items with appropriate change actions (`revise` for Released items, `release` for Draft items)

`hasRestricted` in the answer says that some designs holding usage copies of an affected item were not linked, because the user or the creator of the change order cannot open them.

### affirm_link

Record that a trace link's claim still holds for the versions its two ends currently name, which clears its suspect flag. Affirming is a review record, not an edit of the link: it changes nothing the link says and needs no change order, even on released items. Charges `update` on the source item's own type, like `POST /api/v1/relationships/{id}/affirm`. The preview names the claim and why it is suspect; the assistant is told to affirm only once the user has judged the claim still true, never to silence a flag.

### initiate_collaborative_design

Launch an interactive collaborative design workspace. Unlike other write tools, this does not require confirmation -- creating a design session is lightweight and non-destructive. Requires a `programId` (UUID or code). Returns a workspace URL that the UI renders as an "Open Design Workspace" button.

---

## Confirmation Flow

Write operations use a two-step confirmation flow to prevent unintended modifications.

### How It Works

```
User: "Create a new part called Motor Assembly"

  1. AI calls create_item
  2. Tool returns { requiresConfirmation: true, confirmationToken: "...", confirmationMessage: "...", confirmationDetails: {...} }
  3. The panel renders a ConfirmationCard; the AI ends its turn

User clicks "Confirm"

  4. The panel calls POST /api/v1/ai/confirmations/respond { confirmationToken, approved: true }
  5. The panel sends "Approved: go ahead with create_item for "Motor Assembly", exactly as previewed."
  6. AI calls create_item again with the same arguments plus the confirmationToken
  7. Tool redeems the token and executes the operation
  8. AI reports the result (item number, success/failure)
```

### What the token proves

The token is minted by the server on the preview, bound to the user, the tool and a hash of the exact previewed arguments, and redeems once. That alone proves only that a preview happened: the token is in the tool result, the model reads tool results, and a model that called the tool twice in one turn would have previewed and executed a write nobody saw.

So a token minted for the chat panel is also **approval-gated**. It will not redeem until step 4 has recorded the user's approval, and step 4 is an authenticated request from the user's browser — a tool call cannot make it, and neither can anything the model gets the panel to render, since it is a `POST` with a JSON body. The chat message in step 5 only tells the model it may proceed; it grants nothing.

| Situation                                           | Result                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Model repeats the call before the user has answered | Refused with an explanation; nothing is written, the token stays live and no second card is minted      |
| User clicks Cancel                                  | The token is spent; a repeat of the call yields a fresh preview, never an execution                     |
| User answers after the window closed                | The approval is refused; the card says it expired and nothing changed                                   |
| Arguments differ from the preview                   | The token is burned and a fresh preview returned — what executes is always exactly what the card showed |

A card can be answered for 15 minutes; once approved, the model has 5 minutes to make the confirmed call. Confirm and Cancel are disabled while a response is streaming.

Over MCP there is no panel, so tokens there are not approval-gated: showing the preview and collecting the user's approval is the external agent's contract (see [MCP](mcp.md)). A token minted over MCP cannot be redeemed from the chat surface.

Implementation: `cascadia-api/src/ai/tools/confirmation-store.ts` (`issueConfirmationToken`, `respondToConfirmation`, `redeemConfirmationToken`), table `ai_write_confirmations`.

### ConfirmationCard Component

The `ConfirmationCard` (`cascadia-web/src/components/ai/ConfirmationCard.tsx`) displays:

- An alert icon color-coded by action type (cyan for create/update, amber for transition, red for delete)
- The confirmation message explaining what will happen
- Structured details: item type, item name, design name, ECO number, and additional info
- **Confirm** and **Cancel** buttons

After responding, the card collapses to a static badge showing "Confirmed" (green) or "Cancelled" (grey), or to a notice that the confirmation expired.

### ECO Suggestion Flow

When a write operation targets a released design without an ECO, the tool does not fail. Instead it returns a `suggestCreateChangeOrder` flag with a message like:

> "The design 'Widget Assembly Prototype' has released items and requires an ECO to add new items. Would you like me to create an ECO first?"

The AI then offers to create the ECO before retrying the original operation.

### Failure Responses

A write tool reports failures in its own response (`{ success: false, error }`),
never as a thrown protocol error — so the `error` string is the only diagnostic
the model gets. `ValidationError` carries the offending fields in `fieldErrors`
and leaves `message` as the bare string "Validation failed"; the handlers fold
those fields back in, so a rejected write reads:

> `Validation failed: designId: Design is required`

rather than "Validation failed". Without the field name and the accepted
values, a model cannot self-correct and simply repeats the rejected call.

---

## Provider Support

The AI assistant supports multiple LLM providers through TanStack AI adapters.

### Supported Providers

| Provider               | Status    | Default Model       | Adapter                                            |
| ---------------------- | --------- | ------------------- | -------------------------------------------------- |
| **Anthropic** (Claude) | Supported | `claude-sonnet-5-5` | `@tanstack/ai-anthropic`                           |
| **OpenAI** (GPT)       | Supported | `gpt-5.6-terra`     | `@tanstack/ai-openai`                              |
| **DeepSeek**           | Supported | `deepseek-chat`     | `@tanstack/ai-openai` (OpenAI-compatible endpoint) |
| **Google** (Gemini)    | Supported | `gemini-3.6-flash`  | `@tanstack/ai-openai` (OpenAI-compatible endpoint) |
| **Ollama** (local)     | Supported | `llama3.3`          | `@tanstack/ai-openai` (OpenAI-compatible endpoint) |

Defaults live in `DEFAULT_MODEL` in `cascadia-commons/src/ai/model-catalog.ts` and are re-exported as `DEFAULT_MODELS` from `adapters.ts`, so there is one place to change them.

### Model Discovery

The admin model picker is populated at runtime rather than from a hardcoded list. `listProviderModels()` in `cascadia-api/src/ai/model-discovery.ts` queries each provider's own list-models endpoint, and `POST /api/v1/admin/ai-settings/models` exposes it to the UI:

| Provider  | Endpoint             | Notes                                                                                   |
| --------- | -------------------- | --------------------------------------------------------------------------------------- |
| Anthropic | `GET /v1/models`     | Chat models only, newest first, with display names. Cursor-paginated on `after_id`.     |
| OpenAI    | `GET /v1/models`     | Returns every model the key can reach; non-chat families are excluded by name.          |
| Gemini    | `GET /v1beta/models` | Native endpoint (not the OpenAI-compatible one) — carries `supportedGenerationMethods`. |
| Ollama    | `GET /api/tags`      | Whatever the operator has pulled locally.                                               |

When discovery cannot run — no API key entered yet, provider unreachable, air-gapped install — the picker falls back to `FALLBACK_MODELS` in `model-catalog.ts` and says so. That list is a safety net, not the source of truth; expect it to drift.

Gemini keys are sent in the `x-goog-api-key` header rather than the documented `?key=` query parameter, to keep them out of request and proxy logs.

### Provider Selection

The `getAdapter()` function in `cascadia-api/src/ai/adapters.ts` creates the appropriate TanStack AI adapter based on the provider configuration. It accepts a provider type, model name, API key, and optional base URL.

OpenAI's adapter supports a custom `baseURL` parameter, which enables use with OpenAI-compatible APIs (Azure OpenAI, local proxies, etc.).

---

## Admin Configuration

AI settings can be configured at two levels: globally or per-program.

### Configuration Priority

When the chat endpoint processes a request, it resolves the provider configuration in this order:

1. **Program-specific settings** -- If the session has a `programId` and that program has AI settings in `ai_settings`, use them
2. **Global settings** -- If no program-specific settings exist, use the global row (where `programId` is NULL)
3. **Environment variables** -- Fall back to `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`

This allows different programs to use different providers or models.

### Environment Variables

| Variable                       | Description                                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `AI_CHAT_HISTORY_TOKEN_BUDGET` | Tokens of history replayed per chat turn (default 24000) — see [Context and Loop Limits](#context-and-loop-limits) |
| `OPENAI_API_KEY`               | OpenAI API key (fallback if no DB settings)                                                                        |
| `OPENAI_MODEL`                 | Override default OpenAI model                                                                                      |
| `OPENAI_BASE_URL`              | Custom OpenAI-compatible endpoint                                                                                  |
| `ANTHROPIC_API_KEY`            | Anthropic API key (fallback if no DB settings)                                                                     |
| `ANTHROPIC_MODEL`              | Override default Anthropic model                                                                                   |
| `DEEPSEEK_API_KEY`             | DeepSeek API key (fallback if no DB settings)                                                                      |
| `DEEPSEEK_MODEL`               | Override default DeepSeek model                                                                                    |
| `DEEPSEEK_BASE_URL`            | Custom DeepSeek-compatible endpoint                                                                                |

### Settings API

The settings API (`/api/v1/ai/settings`) manages provider configuration stored in the `ai_settings` table.

| Endpoint                            | Method | Permission           | Description              |
| ----------------------------------- | ------ | -------------------- | ------------------------ |
| `/api/v1/ai/settings?programId=...` | GET    | Authenticated        | Get settings for a scope |
| `/api/v1/ai/settings`               | POST   | `ai_settings:create` | Create settings          |
| `/api/v1/ai/settings`               | PUT    | `ai_settings:update` | Update settings          |

**Security**: API keys stored in the database are encrypted at rest using the `@/crypto/encryption` module. The GET endpoint masks API keys in responses (returns `***` instead of the actual key). Keys with known provider prefixes (`sk-`, `key-`) are detected as plaintext and skipped during decryption.

### Enabling/Disabling AI

Each settings row has an `enabled` boolean flag. When disabled, the chat endpoint returns a 503 response with a `FEATURE_DISABLED` error code. The `isAIEnabled()` function checks settings in the same priority order as provider config resolution.

---

## Tool Definitions

Tools are defined using TanStack AI's `toolDefinition()` function with Zod schemas for both input and output validation. This provides type safety across the entire stack -- the LLM receives the schema, handlers validate against it, and TypeScript catches mismatches at compile time.

### Definition Structure

Each tool definition includes:

- **`name`** -- Unique identifier (e.g., `search_items`)
- **`description`** -- Natural language description the LLM uses to decide when to call the tool
- **`inputSchema`** -- Zod schema defining the parameters
- **`outputSchema`** -- Zod schema defining the return type

### Tool Registration

Tools are assembled in `cascadia-api/src/ai/tools/index.ts`:

- **`createServerTools(context)`** -- Returns all 17 tools (8 read + 2 dialog + 6 write + 1 design engine) bound to a user context
- **`createSearchTools(context)`** -- Returns 5 lightweight tools (search_items, get_item_details, offer_navigation, search_programs, search_designs) for search mode

The `context` object carries `userId`, `sessionId`, `programId`, and `designId` through to every handler.

### Complete Tool Reference

| #   | Tool                            | Category | Permission             | Description                                    |
| --- | ------------------------------- | -------- | ---------------------- | ---------------------------------------------- |
| 1   | `search_items`                  | Read     | `parts:read`           | Search items by type, query, state, design     |
| 2   | `get_item_details`              | Read     | `parts:read`           | Get full item details by ID or item number     |
| 3   | `get_bom`                       | Read     | `parts:read`           | Get BOM children for a part                    |
| 4   | `get_where_used`                | Read     | `parts:read`           | Find parent assemblies using an item           |
| 5   | `analyze_change_impact`         | Read     | `parts:read`           | Analyze change impact with risk assessment     |
| 6   | `offer_navigation`              | Read     | None                   | Generate navigation URL for UI button          |
| 7   | `search_programs`               | Read     | `programs:read`        | Search programs by name, code, customer        |
| 8   | `search_designs`                | Read     | `designs:read`         | Search designs by name, code, program          |
| 9   | `create_item`                   | Write    | `<type>:create`        | Create any item type except ChangeOrder        |
| 10  | `update_item`                   | Write    | `<type>:update`        | Update item properties                         |
| 11  | `create_relationship`           | Write    | `<source type>:update` | Create BOM, Document, or Affects relationship  |
| 12  | `transition_item_state`         | Write    | `<type>:update`        | Transition workflow state                      |
| 13  | `create_change_order`           | Write    | `change_orders:create` | Create ECO with branches and affected items    |
| 14  | `initiate_collaborative_design` | Design   | `parts:create`         | Launch collaborative design workspace          |
| 15  | `request_user_input`            | Dialog   | `parts:read`           | Collect details through a form dialog          |
| 16  | `suggest_actions`               | Dialog   | `parts:read`           | Offer next steps as clickable actions          |
| 17  | `get_suspect_links`             | Read     | `parts:read`           | List trace links with their suspect state      |
| 18  | `affirm_link`                   | Write    | `<source type>:update` | Affirm a trace link, clearing its suspect flag |

`<type>` is the target item's own RBAC resource — `documents` for a Document,
`tasks` for a Task, `change_orders` for a ChangeOrder — resolved through the
same `ITEM_TYPE_RESOURCES` map the REST routes use, and fail-closed to `parts`
for a type with no mapping. `update_item` and `transition_item_state` resolve
it from the stored item, so the grant that admits an edit is the grant for the
thing being edited. Routing an `update_item` through a `changeOrderId` requires
`change_orders:update` **in addition**, because it mutates the ECO's scope.
`create_relationship` resolves `<source type>` the same way, from the
relationship's `sourceItemId` — the end whose relationships gain an edge. Its
target is not charged at the type level; both ends are still gated at the
instance level by `requireItemAccess`.

These tuples are checked in the tool wrapper, which is the only RBAC gate on
this path: the services below it do not re-check. The wrapper also intersects
an API key's scope with the user's role permissions, so a key can narrow what a
tool reaches but never widen it — over MCP, and on `POST /api/v1/ai/chat`
when a key makes the request. RBAC is type-level only — the
instance-level program and design boundaries are drawn inside each handler.

---

## Architecture

### System Layers

```
Frontend (Browser)
  ChatPanel + useChat hook (@tanstack/ai-react)
  fetchServerSentEvents('/api/v1/ai/chat')
       |
       | SSE Stream
       v
API Layer (Server)
  POST /api/v1/ai/chat
    - Authenticates user
    - Loads/creates session
    - Loads provider config
    - Builds system prompt via KnowledgeService
    - Calls chat() with adapter + tools
    - Returns SSE stream via toServerSentEventsResponse()
       |
       v
Service Layer
  KnowledgeService  -- Schema introspection, system prompt generation
  SessionService    -- Session + message persistence
  Adapters          -- Provider-specific TanStack AI adapters
  Tool Handlers     -- Permission-checked tool implementations
       |
       v
Database
  ai_chat_sessions  -- Conversation persistence
  ai_chat_messages  -- Message history
  ai_settings       -- Provider configuration
  ai_usage_logs     -- Audit trail for tool usage
```

### Request Flow

1. The user types a message in the `ChatInput` component
2. `ChatPanel` creates a session if needed (`POST /api/v1/ai/sessions`)
3. `useChat` from `@tanstack/ai-react` sends the message via `fetchServerSentEvents` to `POST /api/v1/ai/chat`
4. The API handler:
   a. Verifies authentication and session ownership
   b. Checks if AI is enabled for the program scope
   c. Loads provider configuration (program-specific, global, or env vars)
   d. Calls `KnowledgeService.generateSchemaContext()` to reflect on the `ItemTypeRegistry` and build schema-aware context
   e. Builds a system prompt with user context, item type definitions, versioning model, and tool documentation
   f. Loads message history from the database
   g. Saves the user message
   h. Creates tools bound to the user's permission context via `createServerTools()`
   i. Calls `chat()` from `@tanstack/ai` with the adapter, messages, and tools
   j. Wraps the response stream in a `toServerSentEventsResponse()` with session ID header
5. The response streams back as Server-Sent Events (SSE)
6. `useChat` on the client processes chunks and updates the message list in real time
7. After the stream completes, the assistant's full response is saved to `ai_chat_messages`

### Context and Loop Limits

Three bounds keep a conversation's cost and length in check. All three apply in `POST /api/v1/ai/chat`.

**History budget.** The session's stored transcript is not replayed whole. `fitHistory` (`cascadia-api/src/ai/history.ts`) cuts it to a token budget in two passes, cheapest loss first:

1. Tool results in all but the two newest turns are shortened to their first 400 characters, with a note that the rest was left out and the tool can be called again. They are most of a transcript's bulk and the least useful part once the assistant has answered from them.
2. The oldest turns are then dropped, whole, until the rest fits. When any are, the model is told so in a system prompt of its own (`HISTORY_TRIMMED_NOTE`), so it asks rather than guesses about what it cannot see.

A turn — a user message and everything up to the next — is the unit, so a tool call is never sent without its result. The newest turn is always kept. The budget is an estimate (three characters per token) and defaults to 24,000 tokens; set `AI_CHAT_HISTORY_TOKEN_BUDGET` to change it, lower for a small local model or higher for a large-context one. Nothing is deleted: the full transcript stays in `ai_chat_messages` and the panel still shows all of it.

**Output cap.** Each model turn may write at most 4,096 tokens.

**Turn cap.** One request may take 12 model turns in chat mode and 5 in search mode, where a turn is either an answer or a round of tool calls.

### KnowledgeService

The `KnowledgeService` (`cascadia-api/src/ai/KnowledgeService.ts`) makes the AI schema-aware by:

1. **Reflecting on ItemTypeRegistry** -- Enumerates all registered item types (Part, Document, ChangeOrder, etc.) with their fields, states, relationships, and permissions
2. **Extracting field definitions** -- Converts Zod schemas to JSON Schema format, then extracts field names, types, descriptions, and required flags
3. **Building the system prompt** -- Produces a structured prompt that tells the AI about available item types, the ECO-as-Branch versioning model, the user's identity and roles, and detailed instructions for each tool
4. **Search mode prompt** -- A separate, concise prompt for search mode that instructs the AI to search immediately and return structured results

The system prompt includes the current program and design context, so the AI understands what scope the user is working in.

### Permission Enforcement

Every tool handler is wrapped with `withPermissionAndAudit()` (for read tools) or `withWritePermissionAndAudit()` (for write tools) from `cascadia-api/src/ai/tools/permission-wrapper.ts`. These wrappers:

1. **Check permissions** via `permissionService.canUser()` before executing the handler
2. **Throw on denial** with a descriptive error message the AI can relay to the user
3. **Log to audit table** -- Every tool invocation (success or failure) is recorded in `ai_usage_logs` with the tool name, parameters, result, error (if any), and duration

### Audit Trail

The `ai_usage_logs` table records every tool invocation:

| Column                           | Description                          |
| -------------------------------- | ------------------------------------ |
| `tool_name`                      | Which tool was called                |
| `tool_params`                    | Input parameters (JSONB)             |
| `tool_result`                    | Output result (JSONB, null on error) |
| `error`                          | Error message if the tool failed     |
| `duration_ms`                    | Execution time                       |
| `user_id`                        | Who triggered the action             |
| `session_id`                     | Which chat session                   |
| `input_tokens` / `output_tokens` | Token usage (when available)         |
| `provider` / `model`             | Which LLM was used                   |

For write operations, the `_meta` field within `tool_params` includes additional audit data: `actionType`, `affectedItemIds`, `wasConfirmed`, and a `transactionId`.

### Streaming

Responses use Server-Sent Events (SSE) for real-time streaming:

1. `chat()` from `@tanstack/ai` returns an async iterable of chunks
2. The API route wraps this in a `transformedStream` generator that accumulates the full response text
3. `toServerSentEventsResponse()` converts the iterable into an SSE `Response` with `text/event-stream` content type
4. On the client, `fetchServerSentEvents` (from `@tanstack/ai-react`) reconnects to the SSE endpoint and feeds chunks into `useChat`'s message state
5. The `onFinish` callback fires when the stream ends, triggering a session list refresh

The API sets `X-Session-Id` and `X-Request-Id` headers on the SSE response for traceability.

---

## Auto-Filling New Parts and Tools

The Part and Tool create forms accept a dropped (or pasted) **web link** or **image** and fill their empty fields from it, so a new item can start from a supplier page, a product photo, a nameplate, or a spec sheet rather than a blank form.

### What can be dropped

| Source                                     | How it is read                                                                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| A link to a web page                       | Fetched server-side, reduced to text, and sent to the model. Saved as a `link` custom attribute either way.                        |
| A link straight to an image                | Fetched server-side (an image dragged out of another browser tab arrives this way) and sent to the model as an image.              |
| Image files (PNG, JPEG, GIF, WebP, BMP, …) | Downscaled in the browser to 1568 px on the long edge, re-encoded as JPEG, and sent to the model. Up to four per drop.             |
| A pasted screenshot                        | Same as an image file. A pasted _link_ counts only outside a text field — inside one it is the user typing, and the field gets it. |

Anything else dropped (a PDF, a STEP file) is declined with a toast; files can be attached once the item exists.

### What gets filled

Suggestions land only in fields that are still empty or at their create-form default — nothing the user has typed is overwritten. Beyond the base fields, the model's other findings (part numbers, dimensions, ratings, …) become custom attributes, at most 20 per drop.

- **Parts**: name, description, part type, material, weight and unit, cost and currency, lead time. Dropped images are held on the form and attached as the part's files when it is saved, the first as its thumbnail.
- **Tools**: name, subtype, manufacturer, model, location, notes. The suggested subtype is held to the catalog (`TOOL_SUBTYPES` in `cascadia-manufacturing/src/items/types/tool.ts`), and the catalog — not the model — decides the tool's group. For subtypes with a capabilities schema (`CAPABILITY_SCHEMAS`: FDM and SLA printers, CNC and manual mills and lathes, laser cutters, press brakes, saws, drill presses, surface grinders) the model is shown the schema's keys and value shapes, and its answer is validated key by key against that same schema, so nothing suggested can fail validation on save.

### When AI is not connected

The drop still works: a link is saved as the `link` attribute and images are still attached on save; the form says that nothing was read, and why. A reached monthly token budget answers `429` rather than an empty result. A provider error — including a text-only model handed an image — is reported as one, distinct from "nothing found".

### Bounds and safety

Links pass `assertSafeUrl` (http/https only; no loopback, private or link-local hosts) before the first request and again at every redirect hop, which the fetcher follows by hand. Pages are read up to 1 MB and reduced to 8,000 characters of text; images up to 4 MB each. Every extraction writes an `ai_usage_logs` row against the user who dropped the source, with a null program — the item does not exist yet — so it counts toward the global budget.

Server code lives in `cascadia-api/src/items/enrichment/` (`enrich-item.ts`, `fetch-source.ts`, `html-to-text.ts`, `limits.ts`); the client side in `cascadia-web/src/components/items/` (`useDropEnrichment.ts`, `enrichment-sources.ts`, `image-payload.ts`, `apply-enrichment.ts`, `DropOverlay.tsx`, `PendingImageStrip.tsx`).

---

## API Reference

| Endpoint                           | Method | Auth                                                | Description                                                                                  |
| ---------------------------------- | ------ | --------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `/api/v1/ai/chat`                  | POST   | Authenticated                                       | Send a chat message, receive SSE stream                                                      |
| `/api/v1/ai/sessions`              | GET    | Authenticated                                       | List user's sessions                                                                         |
| `/api/v1/ai/sessions`              | POST   | Authenticated                                       | Create a new session                                                                         |
| `/api/v1/ai/sessions/:id`          | GET    | Authenticated (owner)                               | Get session details                                                                          |
| `/api/v1/ai/sessions/:id`          | DELETE | Authenticated (owner)                               | Delete session and messages                                                                  |
| `/api/v1/ai/sessions/:id/messages` | GET    | Authenticated (owner)                               | Get message history                                                                          |
| `/api/v1/ai/dialogs/:id`           | GET    | Authenticated (owner)                               | Get the payload behind a dialog button                                                       |
| `/api/v1/ai/confirmations/respond` | POST   | Authenticated (token owner)                         | Approve or cancel a write the assistant previewed                                            |
| `/api/v1/ai/settings`              | GET    | Authenticated                                       | Get AI settings                                                                              |
| `/api/v1/ai/settings`              | POST   | `ai_settings:create`                                | Create AI settings                                                                           |
| `/api/v1/ai/settings`              | PUT    | `ai_settings:update`                                | Update AI settings                                                                           |
| `/api/v1/items/enrich`             | POST   | `create` on the item's resource (`parts` / `tools`) | Suggest fields, attributes and (tools) capabilities from a web link and/or up to four images |
| `/api/v1/items/enrich-from-url`    | POST   | as above                                            | Deprecated alias of `/items/enrich`, kept because v1 is additive-only                        |

---

## Key Source Files

| File                                                    | Purpose                                                                 |
| ------------------------------------------------------- | ----------------------------------------------------------------------- |
| `cascadia-api/src/ai/adapters.ts`                       | Provider adapter factory and config loading                             |
| `cascadia-api/src/ai/SessionService.ts`                 | Session and message persistence                                         |
| `cascadia-api/src/ai/KnowledgeService.ts`               | Schema introspection and system prompt generation                       |
| `cascadia-web/src/ai/chat-context.tsx`                  | React context for panel state management                                |
| `cascadia-web/src/ai/chat-page.ts`                      | The page the panel is open on, as route ids                             |
| `cascadia-api/src/ai/page-context.ts`                   | Verifies those ids and resolves them to item, design and program        |
| `cascadia-api/src/ai/tools/definitions.ts`              | Read-only tool definitions (Zod schemas)                                |
| `cascadia-api/src/ai/tools/write-definitions.ts`        | Write tool definitions with confirmation schemas                        |
| `cascadia-api/src/ai/tools/handlers.ts`                 | Read-only tool handler implementations                                  |
| `cascadia-api/src/ai/tools/write-handlers.ts`           | Write tool handler implementations                                      |
| `cascadia-api/src/ai/tools/permission-wrapper.ts`       | Permission checking and audit logging wrapper                           |
| `cascadia-api/src/ai/tools/index.ts`                    | Tool assembly and exports                                               |
| `cascadia-api/src/db/schema/ai.ts`                      | Database schema for sessions, messages, settings, usage logs            |
| `cascadia-web/src/components/ai/ChatPanel.tsx`          | Main chat sidebar component                                             |
| `cascadia-web/src/components/ai/ChatMessage.tsx`        | Message rendering with Markdown and tool results                        |
| `cascadia-web/src/components/ai/ChatInput.tsx`          | Input component with Send/Search modes                                  |
| `cascadia-web/src/components/ai/ChatPanelButton.tsx`    | Edge button to open the panel                                           |
| `cascadia-web/src/components/ai/ConfirmationCard.tsx`   | Confirmation UI for write operations                                    |
| `cascadia-api/src/server/routes/ai.ts`                  | Chat, session, message history, and settings endpoints                  |
| `cascadia-api/src/ai/tools/dialog-definitions.ts`       | `request_user_input` and `suggest_actions` definitions                  |
| `cascadia-api/src/ai/tools/dialog-handlers.ts`          | Dialog tool handlers (validate, store, return descriptor)               |
| `cascadia-commons/src/ai/dialogs.ts`                    | Dialog kinds, payloads, and model-input schemas (shared by api and web) |
| `cascadia-api/src/ai/dialogs/DialogService.ts`          | Dialog storage and the `presentDialog()` seam                           |
| `cascadia-api/src/ai/dialogs/builders.ts`               | Grid and graph payloads built from read-tool results                    |
| `cascadia-web/src/components/ai/message-parts.ts`       | Matches tool results back to calls: offers, cards, dialogs              |
| `cascadia-web/src/components/ai/dialogs/ChatDialog.tsx` | The dialog modal, with grid, graph, form, and actions views             |
