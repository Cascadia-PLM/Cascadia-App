// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The default lifecycles of this module's item types. Registered with core's
 * defaults in `register.server.ts`, so a seed writes them with core's own.
 */

import { REQUIREMENTS_LIFECYCLE_IDS } from './definitions'
import type {
  DefaultLifecycle,
  DefaultLifecycleLink,
} from '@/items/default-lifecycles'
import { withLayout } from '@/items/default-lifecycles'

/**
 * Requirements: Driven (versioned, ECO-released) with review progress as
 * pre-release states — Draft → Proposed → Approved, Rejected with a way back
 * — reached by manual transitions; release maps Approved → Released. The old
 * `requirements.status` column carried these positions beside the lifecycle;
 * they are the lifecycle now. Verification outcome (Passed/Failed) remains the
 * measured `verificationStatus`, not a state.
 */
export const REQUIREMENT_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'Proposed',
      name: 'Proposed',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Approved',
      name: 'Approved',
      color: 'cyan',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Rejected',
      name: 'Rejected',
      color: 'orange',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Released',
      name: 'Released',
      color: 'green',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Superseded',
      name: 'Superseded',
      color: 'slate',
      isInitial: false,
      isFinal: true,
    },
    {
      id: 'Obsolete',
      name: 'Obsolete',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'req-t1',
      name: 'Propose',
      fromStateId: 'Draft',
      toStateId: 'Proposed',
    },
    {
      id: 'req-t2',
      name: 'Approve',
      fromStateId: 'Proposed',
      toStateId: 'Approved',
    },
    {
      id: 'req-t3',
      name: 'Reject',
      fromStateId: 'Proposed',
      toStateId: 'Rejected',
    },
    {
      id: 'req-t4',
      name: 'Rework',
      fromStateId: 'Rejected',
      toStateId: 'Draft',
    },
    {
      id: 'req-t5',
      name: 'Rework',
      fromStateId: 'Approved',
      toStateId: 'Draft',
    },
  ],
  changeActionMappings: {
    release: {
      fromState: 'Approved',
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
    'Requirement lifecycle. Draft → Proposed → Approved by review; release, revision and obsolescence go through ECOs.',
  applicableItemTypes: ['Requirement'],
}

export const TEST_PLAN_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'Active',
      name: 'Active',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Completed',
      name: 'Completed',
      color: 'green',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Archived',
      name: 'Archived',
      color: 'slate',
      isInitial: false,
      isFinal: true,
    },
    {
      id: 'Obsolete',
      name: 'Obsolete',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'tp-t1',
      name: 'Activate',
      fromStateId: 'Draft',
      toStateId: 'Active',
    },
    {
      id: 'tp-t2',
      name: 'Complete',
      fromStateId: 'Active',
      toStateId: 'Completed',
    },
    {
      id: 'tp-t3',
      name: 'Archive',
      fromStateId: 'Completed',
      toStateId: 'Archived',
    },
    {
      id: 'tp-t4',
      name: 'Obsolete',
      fromStateId: 'Draft',
      toStateId: 'Obsolete',
    },
    {
      id: 'tp-t5',
      name: 'Obsolete',
      fromStateId: 'Active',
      toStateId: 'Obsolete',
    },
    {
      id: 'tp-t6',
      name: 'Obsolete',
      fromStateId: 'Completed',
      toStateId: 'Obsolete',
    },
  ],
  lifecycleType: 'Free' as const,
  applicableItemTypes: ['TestPlan'],
}

/**
 * Draft / Active / Obsolete — the procedure's own life. Execution results are
 * not states: they live in `test_cases.execution_status` and the execution
 * history, written by `VerificationService.recordExecution`, and the
 * requirements a test verifies derive their verification status from them.
 * Until v4 the lifecycle carried Not Run / Passed / Failed / Blocked states
 * beside that column, two truths that the page showed side by side and that
 * only agreed when someone transitioned by hand; migration 0011 moved every
 * test case sitting in one of them to Active, keeping the result as the
 * execution status.
 */
export const TEST_CASE_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'Active',
      name: 'Active',
      color: 'green',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Obsolete',
      name: 'Obsolete',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'tc-t1',
      name: 'Activate',
      fromStateId: 'Draft',
      toStateId: 'Active',
    },
    {
      id: 'tc-t2',
      name: 'Return to Draft',
      fromStateId: 'Active',
      toStateId: 'Draft',
    },
    {
      id: 'tc-t3',
      name: 'Obsolete',
      fromStateId: 'Draft',
      toStateId: 'Obsolete',
    },
    {
      id: 'tc-t4',
      name: 'Obsolete',
      fromStateId: 'Active',
      toStateId: 'Obsolete',
    },
  ],
  lifecycleType: 'Free' as const,
  applicableItemTypes: ['TestCase'],
}

export const REQUIREMENTS_LIFECYCLES: ReadonlyArray<{
  lifecycle: DefaultLifecycle
  link: DefaultLifecycleLink
}> = [
  {
    lifecycle: {
      id: REQUIREMENTS_LIFECYCLE_IDS.requirement,
      name: 'Requirement - Default Lifecycle',
      lifecycleType: 'Driven',
      definition: withLayout(REQUIREMENT_LIFECYCLE_DEFINITION),
      // v2: review progress (Proposed/Approved/Rejected) absorbed from the old
      // requirements.status column; release maps from Approved. v3: layout.
      // v4: top-to-bottom layout.
      version: 4,
    },
    link: {
      itemType: 'Requirement',
      lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.requirement,
    },
  },
  {
    lifecycle: {
      id: REQUIREMENTS_LIFECYCLE_IDS.testPlan,
      name: 'Test Plan - Default Lifecycle',
      lifecycleType: 'Free',
      definition: withLayout(TEST_PLAN_LIFECYCLE_DEFINITION),
      // v3: top-to-bottom layout
      version: 3,
    },
    link: {
      itemType: 'TestPlan',
      lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.testPlan,
    },
  },
  {
    lifecycle: {
      id: REQUIREMENTS_LIFECYCLE_IDS.testCase,
      name: 'Test Case - Default Lifecycle',
      lifecycleType: 'Free',
      definition: withLayout(TEST_CASE_LIFECYCLE_DEFINITION),
      // v3: top-to-bottom layout. v4: Draft / Active / Obsolete — the execution
      // result states left the lifecycle (migration 0011 moves installed rows).
      version: 4,
    },
    link: {
      itemType: 'TestCase',
      lifecycleDefinitionId: REQUIREMENTS_LIFECYCLE_IDS.testCase,
    },
  },
]
