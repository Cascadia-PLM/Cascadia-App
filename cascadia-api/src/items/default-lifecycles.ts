// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * Default lifecycle definitions for every item type.
 *
 * Every item type must have a lifecycle — "no lifecycle" is what every
 * `?? 'Released'` / `|| 'Draft'` fallback used to paper over, and those
 * fallbacks are gone. These are the shipped defaults: `scripts/seed-minimal.ts`
 * seeds them into real databases and the test global-setup seeds them into
 * whatever database the suite runs against, so services can rely on a
 * lifecycle existing in every environment.
 *
 * These are **configuration, not logic**. State names here are what the
 * defaults happen to call things; nothing in the application may reason from
 * the names. Logic sees only `isInitial` / `isFinal` and the change-action
 * mappings.
 *
 * This is the single source of the shipped defaults: the app seed writes no
 * lifecycle of its own. The two change-order workflows are here too — a
 * ChangeOrder item's state mirrors its workflow instance, so state resolution
 * needs a Driving definition to exist everywhere — and CO test suites still
 * override with their own. Descriptions and the editor's node positions ride
 * along, so a fresh database opens each default laid out and explained.
 */

import { and, eq, sql } from 'drizzle-orm'
// Laid out at module load, synchronously. That is the constraint on ever
// replacing dagre here: an async layout library (elkjs) cannot be called
// from a module-level constant. See the note in
// components/versioning/graph-layout.ts.
import dagre from 'dagre'
import { LIFECYCLE_IDS } from '@cascadia/commons/items/lifecycle-ids'
import { itemTypeConfigs, lifecycleDefinitions, users } from '../db/schema'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import type * as schema from '../db/schema'

type DbInstance = PostgresJsDatabase<typeof schema>

/**
 * Fixed system user for `modifiedBy` on config rows, matching the seed
 * script and test fixtures.
 */
const SYSTEM_USER_ID = '00000000-0000-4000-8000-000000000000'

interface LayoutEdge {
  fromStateId: string
  toStateId: string
}

interface LayoutableDefinition {
  states: ReadonlyArray<{ id: string }>
  transitions?: ReadonlyArray<LayoutEdge>
  changeActionMappings?: Record<
    string,
    { fromState?: string; toState?: string; oldVersionState?: string }
  >
}

/**
 * The definition with dagre-positioned states, so the lifecycle editor opens
 * a shipped default laid out instead of stacked at the origin.
 * Layout edges are the manual transitions plus the moves the change-action
 * mappings describe — a Driven lifecycle has no transitions; its shape *is*
 * its mappings. Same geometry the editor's own auto-layout uses.
 *
 * `rankdir` must stay top-to-bottom: `StateNode` puts its target handle on
 * the top edge and its source handle on the bottom, so a left-to-right rank
 * order — which this shipped until the ECO lifecycle tab exposed it — makes
 * every edge leave downward and loop back up into the next node's top. Four
 * states was enough for the result to read as a knot of crossing lines with
 * the transition labels stacked on top of each other.
 *
 * `nodesep` is wider than dagre would need for the boxes alone because
 * `TransitionEdge` renders each transition's name as a floating label at its
 * midpoint. Dagre knows nothing about those, so siblings that clear each
 * other by node geometry can still collide by label.
 */
export function withLayout<T extends LayoutableDefinition>(definition: T): T {
  const edges: Array<LayoutEdge> = [...(definition.transitions ?? [])]
  for (const move of Object.values(definition.changeActionMappings ?? {})) {
    for (const to of [move.toState, move.oldVersionState]) {
      if (move.fromState && to && to !== move.fromState) {
        edges.push({ fromStateId: move.fromState, toStateId: to })
      }
    }
  }
  const width = 180
  const height = 80
  const graph = new dagre.graphlib.Graph()
  graph.setDefaultEdgeLabel(() => ({}))
  graph.setGraph({
    rankdir: 'TB',
    ranksep: 120,
    nodesep: 120,
    marginx: 20,
    marginy: 20,
  })
  for (const state of definition.states) {
    graph.setNode(state.id, { width, height })
  }
  for (const edge of edges) graph.setEdge(edge.fromStateId, edge.toStateId)
  dagre.layout(graph)
  return {
    ...definition,
    states: definition.states.map((state) => {
      const node = graph.node(state.id)
      return {
        ...state,
        position: { x: node.x - width / 2, y: node.y - height / 2 },
      }
    }),
  }
}

/**
 * Canonical Driven lifecycle for versioned, ECO-controlled item types
 * (Part, Document, Requirement — and Software, which links to the Part
 * definition). All state changes go through ECOs; the change-action
 * mappings are what the merge applies at release.
 */
export const PART_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      description: 'Item is being created or edited',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'Released',
      name: 'Released',
      description: 'Item is released for use',
      color: 'green',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Superseded',
      name: 'Superseded',
      description: 'Replaced by a newer revision',
      color: 'slate',
      isInitial: false,
      isFinal: true,
    },
    {
      id: 'Obsolete',
      name: 'Obsolete',
      description: 'Item is no longer used',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [],
  changeActionMappings: {
    release: {
      fromState: 'Draft',
      toState: 'Released',
      assignsRevision: true,
    },
    revise: {
      fromState: 'Released',
      newVersionState: 'Released',
      oldVersionState: 'Superseded',
      assignsRevision: true,
    },
    obsolete: {
      fromState: 'Released',
      toState: 'Obsolete',
      assignsRevision: false,
    },
  },
  lifecycleType: 'Driven' as const,
  description:
    'Standard lifecycle for Parts and Documents. All state changes go through ECOs.',
  applicableItemTypes: ['Part'],
}

/** Kanban flow. No 'Draft' — a task enters its own board, at Backlog. */
const TASK_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Backlog',
      name: 'Backlog',
      color: 'slate',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'ToDo',
      name: 'To Do',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'InProgress',
      name: 'In Progress',
      color: 'yellow',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'InReview',
      name: 'In Review',
      color: 'purple',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Done',
      name: 'Done',
      color: 'green',
      isInitial: false,
      isFinal: true,
    },
    {
      id: 'Cancelled',
      name: 'Cancelled',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    { id: 'task-t1', name: 'Ready', fromStateId: 'Backlog', toStateId: 'ToDo' },
    {
      id: 'task-t2',
      name: 'Start',
      fromStateId: 'ToDo',
      toStateId: 'InProgress',
    },
    {
      id: 'task-t3',
      name: 'Submit for Review',
      fromStateId: 'InProgress',
      toStateId: 'InReview',
    },
    { id: 'task-t4', name: 'Done', fromStateId: 'InReview', toStateId: 'Done' },
    {
      id: 'task-t5',
      name: 'Rework',
      fromStateId: 'InReview',
      toStateId: 'InProgress',
    },
    {
      id: 'task-t6',
      name: 'Defer',
      fromStateId: 'InProgress',
      toStateId: 'ToDo',
    },
    {
      id: 'task-t7',
      name: 'Shelve',
      fromStateId: 'ToDo',
      toStateId: 'Backlog',
    },
    {
      id: 'task-t8',
      name: 'Cancel',
      fromStateId: 'Backlog',
      toStateId: 'Cancelled',
    },
    {
      id: 'task-t9',
      name: 'Cancel',
      fromStateId: 'ToDo',
      toStateId: 'Cancelled',
    },
    {
      id: 'task-t10',
      name: 'Cancel',
      fromStateId: 'InProgress',
      toStateId: 'Cancelled',
    },
    {
      id: 'task-t11',
      name: 'Cancel',
      fromStateId: 'InReview',
      toStateId: 'Cancelled',
    },
  ],
  lifecycleType: 'Free' as const,
  applicableItemTypes: ['Task'],
}

const ISSUE_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Open',
      name: 'Open',
      description: 'Issue has been reported and is awaiting triage',
      color: 'blue',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'InProgress',
      name: 'In Progress',
      description: 'Issue is being actively investigated or worked on',
      color: 'yellow',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Pending',
      name: 'Pending',
      description: 'Issue is waiting for external input or action',
      color: 'orange',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Resolved',
      name: 'Resolved',
      description: 'Issue has been resolved but not yet verified',
      color: 'green',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Verified',
      name: 'Verified',
      description: 'Resolution has been verified and confirmed',
      color: 'emerald',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Closed',
      name: 'Closed',
      description: 'Issue is closed and complete',
      color: 'slate',
      isInitial: false,
      isFinal: true,
    },
    {
      id: 'Cancelled',
      name: 'Cancelled',
      description: 'Issue was cancelled (duplicate, invalid, etc.)',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'issue-t1',
      name: 'Start Work',
      description: 'Begin investigating or working on the issue',
      fromStateId: 'Open',
      toStateId: 'InProgress',
    },
    {
      id: 'issue-t2',
      name: 'Put on Hold',
      description: 'Waiting for external input or action',
      fromStateId: 'InProgress',
      toStateId: 'Pending',
    },
    {
      id: 'issue-t3',
      name: 'Resume',
      description: 'Resume work on the issue',
      fromStateId: 'Pending',
      toStateId: 'InProgress',
    },
    {
      id: 'issue-t4',
      name: 'Resolve',
      description: 'Mark the issue as resolved',
      fromStateId: 'InProgress',
      toStateId: 'Resolved',
    },
    {
      id: 'issue-t5',
      name: 'Resolve from Pending',
      description: 'Mark the issue as resolved',
      fromStateId: 'Pending',
      toStateId: 'Resolved',
    },
    {
      id: 'issue-t6',
      name: 'Verify',
      description: 'Verify the resolution',
      fromStateId: 'Resolved',
      toStateId: 'Verified',
    },
    {
      id: 'issue-t7',
      name: 'Reopen',
      description: 'Reopen the issue for further work',
      fromStateId: 'Resolved',
      toStateId: 'InProgress',
    },
    {
      id: 'issue-t8',
      name: 'Close',
      description: 'Close the issue',
      fromStateId: 'Verified',
      toStateId: 'Closed',
    },
    {
      id: 'issue-t9',
      name: 'Cancel from Open',
      description: 'Cancel the issue',
      fromStateId: 'Open',
      toStateId: 'Cancelled',
    },
    {
      id: 'issue-t10',
      name: 'Cancel from InProgress',
      description: 'Cancel the issue',
      fromStateId: 'InProgress',
      toStateId: 'Cancelled',
    },
    {
      id: 'issue-t11',
      name: 'Cancel from Pending',
      description: 'Cancel the issue',
      fromStateId: 'Pending',
      toStateId: 'Cancelled',
    },
  ],
  lifecycleType: 'Free' as const,
  description:
    'Issue tracking lifecycle. Users can manually transition states without ECO approval.',
  applicableItemTypes: ['Issue'],
}

/**
 * The shipped ECO approval workflow. Finals declare `finalKind`; the
 * release-vs-cancel decision is made from that flag alone. Returning to the
 * initial state reopens the change order's scope, and a cancel path exists
 * from every pre-final state — without one a submitted ECO could only ever be
 * approved or sit in review forever.
 */
const CHANGE_ORDER_WORKFLOW_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      color: 'gray',
      description: 'ECO is being prepared',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'InReview',
      name: 'In Review',
      color: 'yellow',
      description: 'ECO is under review',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Approved',
      name: 'Approved',
      color: 'green',
      description: 'ECO has been approved and items are released',
      isInitial: false,
      isFinal: true,
      // Completing here merges branches and assigns revisions
      finalKind: 'release' as const,
    },
    {
      id: 'Cancelled',
      name: 'Cancelled',
      color: 'red',
      description: 'ECO was abandoned; branches are archived unmerged',
      isInitial: false,
      isFinal: true,
      // Completing here archives branches without merging
      finalKind: 'cancel' as const,
    },
  ],
  transitions: [
    {
      id: 't1',
      name: 'Submit for Review',
      fromStateId: 'Draft',
      toStateId: 'InReview',
      description: 'Submit ECO for review',
    },
    {
      id: 't2',
      name: 'Approve',
      fromStateId: 'InReview',
      toStateId: 'Approved',
      // Approved is final with finalKind 'release': completing the workflow
      // runs the merge, which applies each affected item's
      // changeActionMappings — no per-transition actions needed
      description: 'Approve the ECO and release affected items',
    },
    {
      id: 't3',
      name: 'Return to Draft',
      fromStateId: 'InReview',
      toStateId: 'Draft',
      description: 'Send the ECO back for rework',
    },
    {
      id: 't4',
      name: 'Cancel',
      fromStateId: 'InReview',
      toStateId: 'Cancelled',
      description: 'Abandon the ECO; branches are archived unmerged',
    },
    {
      id: 't5',
      name: 'Cancel',
      fromStateId: 'Draft',
      toStateId: 'Cancelled',
      description: 'Abandon the ECO before review',
    },
  ],
  lifecycleType: 'Driving' as const,
  description: 'Simple approval workflow for Engineering Change Orders',
  applicableItemTypes: ['ChangeOrder'],
}

/**
 * Template for ad-hoc change orders (`workflowType: 'flexible'`): each
 * instance adds its own review states and transitions between Start and
 * Complete. Completing releases exactly as the default ECO workflow does.
 */
const FLEXIBLE_CHANGE_ORDER_WORKFLOW_DEFINITION = {
  states: [
    {
      id: 'start',
      name: 'Start',
      color: 'gray',
      description: 'Initial state - add review steps as needed',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'complete',
      name: 'Complete',
      color: 'green',
      description: 'Workflow completed',
      isInitial: false,
      isFinal: true,
      // Completing here merges branches and assigns revisions
      finalKind: 'release' as const,
    },
  ],
  transitions: [
    {
      id: 'complete-transition',
      name: 'Complete',
      fromStateId: 'start',
      toStateId: 'complete',
      // 'complete' is final with finalKind 'release': the merge applies each
      // affected item's changeActionMappings — no actions needed
      description: 'Mark as complete',
    },
  ],
  lifecycleType: 'Driving' as const,
  description:
    'Flexible workflow template for Change Orders. Each instance can customize its own review steps and transitions.',
  applicableItemTypes: ['ChangeOrder'],
}

export interface DefaultLifecycle {
  id: string
  name: string
  lifecycleType: 'Driven' | 'Free' | 'Driving'
  /** `strict` unless the definition is a per-instance template. */
  workflowType?: 'strict' | 'flexible'
  definition: Record<string, unknown>
  /**
   * Bump when the shipped default changes shape. Seeding upgrades an
   * existing row only when its stored version is lower, so a database
   * already holding this or a newer version — including one an admin edited
   * through LifecycleDefinitionService, which bumps the version — is left alone.
   */
  version: number
}

/**
 * Every default item lifecycle, keyed by the well-known ids in
 * `lifecycle-ids.ts`. Software carries no entry: `ITEM_TYPE_LIFECYCLES`
 * links it to the Part definition (driven, ECO-controlled release).
 *
 * Versions: v2 everywhere is the layout-and-descriptions pass that made this
 * module the only source (the seed's copies carried them; now every
 * database gets them). Tool, Work Order and Requirement had already moved
 * for their own reasons and are one higher. The next bump everywhere is the
 * top-to-bottom relayout — `withLayout` had been ranking left-to-right into
 * nodes whose handles are top and bottom, so every shipped default opened as
 * a tangle. An existing database only picks the new geometry up on a re-seed,
 * and only if nobody has edited that row past the shipped version.
 */
const ITEM_LIFECYCLES: Array<DefaultLifecycle> = [
  {
    id: LIFECYCLE_IDS.part,
    name: 'Part - Default Lifecycle',
    lifecycleType: 'Driven',
    definition: withLayout(PART_LIFECYCLE_DEFINITION),
    // v3: top-to-bottom layout
    version: 3,
  },
  {
    id: LIFECYCLE_IDS.document,
    name: 'Document - Default Lifecycle',
    lifecycleType: 'Driven',
    definition: withLayout({
      ...PART_LIFECYCLE_DEFINITION,
      applicableItemTypes: ['Document'],
    }),
    // v3: top-to-bottom layout
    version: 3,
  },
  {
    id: LIFECYCLE_IDS.task,
    name: 'Task - Default Lifecycle',
    lifecycleType: 'Free',
    definition: withLayout(TASK_LIFECYCLE_DEFINITION),
    // v3: top-to-bottom layout
    version: 3,
  },
  {
    id: LIFECYCLE_IDS.issue,
    name: 'Issue - Default Lifecycle',
    lifecycleType: 'Free',
    definition: withLayout(ISSUE_LIFECYCLE_DEFINITION),
    // v3: top-to-bottom layout
    version: 3,
  },
  {
    id: LIFECYCLE_IDS.changeOrder,
    // One name for the definition every strict change type runs — ECO, ECN,
    // MCO and Deviation alike. Migration 0004 renames the row on installs
    // that do not re-seed.
    name: 'Change Order - Standard',
    lifecycleType: 'Driving',
    definition: withLayout(CHANGE_ORDER_WORKFLOW_DEFINITION),
    // v2: the shipped workflow, which used to live only in the app seed,
    // replaces the minimal stand-in this module carried for test databases.
    // v3: the name. v4: top-to-bottom layout.
    version: 4,
  },
  {
    id: LIFECYCLE_IDS.flexibleChangeOrder,
    // The name the change-order form already gave it
    name: 'XCO - Flexible Change Order',
    lifecycleType: 'Driving',
    workflowType: 'flexible',
    definition: withLayout(FLEXIBLE_CHANGE_ORDER_WORKFLOW_DEFINITION),
    // v2: the name. v3: top-to-bottom layout.
    version: 3,
  },
]

/**
 * The item-type → default-lifecycle links this module seeds. The app seed's
 * richer ChangeOrder config (with `lifecyclesByChangeType`) overwrites the
 * bare link on seeded databases, and CO test suites override with their own.
 */
export interface DefaultLifecycleLink {
  itemType: string
  lifecycleDefinitionId: string
  /**
   * The Driving definition each change type runs, for the one type whose
   * instances a change type chooses. Creation starts the workflow, so a
   * change type with no entry cannot be created; the seed maps every one.
   */
  lifecyclesByChangeType?: Record<string, string>
}

const LIFECYCLE_LINKS: Array<DefaultLifecycleLink> = [
  { itemType: 'Part', lifecycleDefinitionId: LIFECYCLE_IDS.part },
  { itemType: 'Document', lifecycleDefinitionId: LIFECYCLE_IDS.document },
  { itemType: 'Task', lifecycleDefinitionId: LIFECYCLE_IDS.task },
  { itemType: 'Issue', lifecycleDefinitionId: LIFECYCLE_IDS.issue },
  {
    itemType: 'ChangeOrder',
    lifecycleDefinitionId: LIFECYCLE_IDS.changeOrder,
    lifecyclesByChangeType: {
      ECO: LIFECYCLE_IDS.changeOrder,
      ECN: LIFECYCLE_IDS.changeOrder,
      Deviation: LIFECYCLE_IDS.changeOrder,
      MCO: LIFECYCLE_IDS.changeOrder,
      XCO: LIFECYCLE_IDS.flexibleChangeOrder,
    },
  },
  // Software shares the Part lifecycle: driven, ECO-controlled release
  { itemType: 'Software', lifecycleDefinitionId: LIFECYCLE_IDS.part },
]

/**
 * Every default item lifecycle: core's, then each module package's. The live
 * array — a seed run after the modules registered sees theirs.
 */
export const DEFAULT_ITEM_LIFECYCLES: ReadonlyArray<DefaultLifecycle> =
  ITEM_LIFECYCLES

/** Which default lifecycle each item type starts on. The live array. */
export const DEFAULT_LIFECYCLE_LINKS: ReadonlyArray<DefaultLifecycleLink> =
  LIFECYCLE_LINKS

/**
 * Add the default lifecycle of an item type a module package owns, and the
 * link that puts the type on it. Seeding (`seedDefaultLifecycles`, the
 * minimal seed) writes whatever is registered when it runs, so the package
 * registers before either does. Registering the same id again replaces it.
 */
export function registerDefaultLifecycle(
  lifecycle: DefaultLifecycle,
  link: DefaultLifecycleLink,
): void {
  const at = ITEM_LIFECYCLES.findIndex((known) => known.id === lifecycle.id)
  if (at >= 0) ITEM_LIFECYCLES[at] = lifecycle
  else ITEM_LIFECYCLES.push(lifecycle)
  const linkAt = LIFECYCLE_LINKS.findIndex(
    (known) => known.itemType === link.itemType,
  )
  if (linkAt >= 0) LIFECYCLE_LINKS[linkAt] = link
  else LIFECYCLE_LINKS.push(link)
}

/**
 * Seed every default item lifecycle and its item-type link, first-writer-wins.
 *
 * Idempotent and non-destructive: `onConflictDoNothing` throughout, so a
 * database already holding richer rows (the app seed's descriptions and
 * layout, a suite's deliberate override, an admin's edits) keeps them. The
 * test global-setup calls this once per run and `scripts/seed-minimal.ts`
 * seeds real databases with it — the seed writes no lifecycle of its own,
 * so a re-seed can only ever upgrade a row, never hand it an older shape.
 */
export async function seedDefaultLifecycles(db: DbInstance): Promise<void> {
  // Config rows reference the system user via modifiedBy
  await db
    .insert(users)
    .values({
      id: SYSTEM_USER_ID,
      email: 'system@test.local',
      name: 'System User',
      passwordHash: 'not-used',
      active: true,
    })
    .onConflictDoNothing()

  for (const lifecycle of DEFAULT_ITEM_LIFECYCLES) {
    const version = lifecycle.version
    await db
      .insert(lifecycleDefinitions)
      .values({
        id: lifecycle.id,
        name: lifecycle.name,
        version,
        workflowType: lifecycle.workflowType ?? 'strict',
        definition: lifecycle.definition,
        isActive: true,
        lifecycleType: lifecycle.lifecycleType,
        drivers: [],
      })
      .onConflictDoUpdate({
        target: lifecycleDefinitions.id,
        set: {
          name: lifecycle.name,
          version,
          workflowType: lifecycle.workflowType ?? 'strict',
          definition: lifecycle.definition,
          lifecycleType: lifecycle.lifecycleType,
        },
        // Upgrade-only: rows at this version or newer — including admin
        // edits, which bump the version through LifecycleDefinitionService — stay put
        setWhere: sql`${lifecycleDefinitions.version} < ${version}`,
      })
  }

  for (const link of DEFAULT_LIFECYCLE_LINKS) {
    await db
      .insert(itemTypeConfigs)
      .values({
        itemType: link.itemType,
        config: {
          lifecycleDefinitionId: link.lifecycleDefinitionId,
          ...(link.lifecyclesByChangeType && {
            lifecyclesByChangeType: link.lifecyclesByChangeType,
          }),
        },
        modifiedBy: SYSTEM_USER_ID,
      })
      .onConflictDoNothing()

    // A row from before the mapping shipped keeps everything it holds and
    // gains the mapping. Creation starts the workflow now, so a database
    // whose ChangeOrder row lacks one could not create a change order at all.
    if (link.lifecyclesByChangeType) {
      await db
        .update(itemTypeConfigs)
        .set({
          config: sql`${itemTypeConfigs.config} || ${JSON.stringify({
            lifecyclesByChangeType: link.lifecyclesByChangeType,
          })}::jsonb`,
        })
        .where(
          and(
            eq(itemTypeConfigs.itemType, link.itemType),
            // Under either spelling: a row from before migration 0005 that
            // carries the old key already has its mapping.
            sql`NOT (${itemTypeConfigs.config} ? 'lifecyclesByChangeType')`,
            sql`NOT (${itemTypeConfigs.config} ? 'workflowsByChangeType')`,
          ),
        )
    }
  }
}
