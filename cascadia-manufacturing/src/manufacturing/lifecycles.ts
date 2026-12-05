// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The default lifecycles of this module's item types. Registered with core's
 * defaults in `register.server.ts`, so a seed writes them with core's own.
 * All four are Free: nothing here is released by a change order.
 */

import { MANUFACTURING_LIFECYCLE_IDS } from './definitions'
import type {
  DefaultLifecycle,
  DefaultLifecycleLink,
} from '@/items/default-lifecycles'
import { withLayout } from '@/items/default-lifecycles'

export const WORK_ORDER_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Not Started',
      name: 'Not Started',
      description: 'Work order is planned but execution has not begun',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'In Progress',
      name: 'In Progress',
      description: 'Execution underway on the shop floor',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Complete',
      name: 'Complete',
      description: 'All quantities completed',
      color: 'green',
      isInitial: false,
      isFinal: true,
      finalKind: 'complete' as const,
    },
    {
      id: 'Cancelled',
      name: 'Cancelled',
      description: 'Work order cancelled before completion',
      color: 'red',
      isInitial: false,
      isFinal: true,
      finalKind: 'cancel' as const,
    },
  ],
  transitions: [
    {
      id: 'wo-t1',
      name: 'Start',
      description: 'Begin execution',
      fromStateId: 'Not Started',
      toStateId: 'In Progress',
    },
    {
      id: 'wo-t2',
      name: 'Cancel',
      description: 'Cancel before starting',
      fromStateId: 'Not Started',
      toStateId: 'Cancelled',
    },
    {
      id: 'wo-t3',
      name: 'Complete',
      description: 'All quantities completed',
      fromStateId: 'In Progress',
      toStateId: 'Complete',
    },
    {
      id: 'wo-t4',
      name: 'Cancel In Progress',
      description: 'Cancel a running work order',
      fromStateId: 'In Progress',
      toStateId: 'Cancelled',
    },
  ],
  lifecycleType: 'Free' as const,
  description:
    'Work order execution lifecycle. Not Started → In Progress → Complete, cancellable until complete.',
  applicableItemTypes: ['WorkOrder'],
}

/**
 * Shop-floor procedures are revised informally — a Free lifecycle, not ECO
 * control. 'Released' here is reached by a manual transition, never by a
 * release mapping, so it is NOT in the released family and the branch/edit
 * machinery correctly ignores it. The frozen manufacturing record comes from
 * the work-order traveler snapshot.
 */
export const WORK_INSTRUCTION_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'InReview',
      name: 'In Review',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Approved',
      name: 'Approved',
      color: 'green',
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
      id: 'Obsolete',
      name: 'Obsolete',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'wi-t1',
      name: 'Submit for Review',
      fromStateId: 'Draft',
      toStateId: 'InReview',
    },
    {
      id: 'wi-t2',
      name: 'Rework',
      fromStateId: 'InReview',
      toStateId: 'Draft',
    },
    {
      id: 'wi-t3',
      name: 'Approve',
      fromStateId: 'InReview',
      toStateId: 'Approved',
    },
    {
      id: 'wi-t4',
      name: 'Release',
      fromStateId: 'Approved',
      toStateId: 'Released',
    },
    {
      id: 'wi-t5',
      name: 'Revise',
      fromStateId: 'Released',
      toStateId: 'Draft',
    },
    {
      id: 'wi-t6',
      name: 'Obsolete',
      fromStateId: 'Released',
      toStateId: 'Obsolete',
    },
  ],
  lifecycleType: 'Free' as const,
  applicableItemTypes: ['WorkInstruction'],
}

/**
 * One machine for the whole tool flow. The old `toolStatus` column
 * (available/in_use/maintenance/retired) ran a second machine beside the
 * lifecycle; its positions are mutually exclusive flow positions, so they
 * ARE lifecycle states — high flip frequency is what Free lifecycles are
 * for. 'Active' split into 'Available' and 'In Use'.
 */
export const TOOL_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Draft',
      name: 'Draft',
      description: 'Tool is being configured and has not been validated',
      color: 'gray',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'Available',
      name: 'Available',
      description: 'Tool is in stock and available for use',
      color: 'green',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'In Use',
      name: 'In Use',
      description: 'Tool is checked out to a work order or operator',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Maintenance',
      name: 'Maintenance',
      description: 'Tool is undergoing maintenance or calibration',
      color: 'yellow',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Retired',
      name: 'Retired',
      description: 'Tool is no longer in service',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'tool-t1',
      name: 'Commission',
      description: 'Mark tool as available for use',
      fromStateId: 'Draft',
      toStateId: 'Available',
    },
    {
      id: 'tool-t2',
      name: 'Check Out',
      description: 'Check the tool out for use',
      fromStateId: 'Available',
      toStateId: 'In Use',
    },
    {
      id: 'tool-t3',
      name: 'Return',
      description: 'Return the tool to available stock',
      fromStateId: 'In Use',
      toStateId: 'Available',
    },
    {
      id: 'tool-t4',
      name: 'Send to Maintenance',
      description: 'Take tool offline for maintenance or calibration',
      fromStateId: 'Available',
      toStateId: 'Maintenance',
    },
    {
      id: 'tool-t5',
      name: 'Send to Maintenance',
      description: 'Take a tool in use offline for maintenance or calibration',
      fromStateId: 'In Use',
      toStateId: 'Maintenance',
    },
    {
      id: 'tool-t6',
      name: 'Return to Service',
      description: 'Return tool to available stock after maintenance',
      fromStateId: 'Maintenance',
      toStateId: 'Available',
    },
    {
      id: 'tool-t7',
      name: 'Retire',
      description: 'Permanently retire tool from service',
      fromStateId: 'Available',
      toStateId: 'Retired',
    },
    {
      id: 'tool-t8',
      name: 'Retire from Maintenance',
      description: 'Retire tool that is currently in maintenance',
      fromStateId: 'Maintenance',
      toStateId: 'Retired',
    },
  ],
  lifecycleType: 'Free' as const,
  description:
    'Tool lifecycle for manufacturing equipment. Draft → Available ↔ In Use, Maintenance ↔ Available, → Retired.',
  applicableItemTypes: ['Tool'],
}

export const PHYSICAL_PART_LIFECYCLE_DEFINITION = {
  states: [
    {
      id: 'Available',
      name: 'Available',
      description: 'Instance exists and can be consumed or put in service',
      color: 'green',
      isInitial: true,
      isFinal: false,
    },
    {
      id: 'Consumed',
      name: 'Consumed',
      description: 'Consumed by a work order (reversible while WO is open)',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'In Service',
      name: 'In Service',
      description: 'Fielded/in use as an end item',
      color: 'blue',
      isInitial: false,
      isFinal: false,
    },
    {
      id: 'Scrapped',
      name: 'Scrapped',
      description: 'Destroyed or disposed — identity retained for history',
      color: 'red',
      isInitial: false,
      isFinal: true,
    },
  ],
  transitions: [
    {
      id: 'pp-t1',
      name: 'Consume',
      description: 'Consumed as material by a work order',
      fromStateId: 'Available',
      toStateId: 'Consumed',
    },
    {
      id: 'pp-t2',
      name: 'Return to Stock',
      description: 'Undo consumption (work order line removed)',
      fromStateId: 'Consumed',
      toStateId: 'Available',
    },
    {
      id: 'pp-t3',
      name: 'Put in Service',
      description: 'Delivered/fielded as an end item',
      fromStateId: 'Available',
      toStateId: 'In Service',
    },
    {
      id: 'pp-t4',
      name: 'Return from Service',
      description: 'Returned from the field',
      fromStateId: 'In Service',
      toStateId: 'Available',
    },
    {
      id: 'pp-t5',
      name: 'Scrap',
      description: 'Destroyed or disposed',
      fromStateId: 'Available',
      toStateId: 'Scrapped',
    },
    {
      id: 'pp-t6',
      name: 'Scrap from Service',
      description: 'Retired from the field and disposed',
      fromStateId: 'In Service',
      toStateId: 'Scrapped',
    },
  ],
  lifecycleType: 'Free' as const,
  description:
    'Physical part lifecycle for serialized units and lots. Available ↔ Consumed / In Service → Scrapped.',
  applicableItemTypes: ['PhysicalPart'],
}

export const MANUFACTURING_LIFECYCLES: ReadonlyArray<{
  lifecycle: DefaultLifecycle
  link: DefaultLifecycleLink
}> = [
  {
    lifecycle: {
      id: MANUFACTURING_LIFECYCLE_IDS.workInstruction,
      name: 'Work Instruction - Default Lifecycle',
      lifecycleType: 'Free',
      definition: withLayout(WORK_INSTRUCTION_LIFECYCLE_DEFINITION),
      // v3: top-to-bottom layout
      version: 3,
    },
    link: {
      itemType: 'WorkInstruction',
      lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.workInstruction,
    },
  },
  {
    lifecycle: {
      id: MANUFACTURING_LIFECYCLE_IDS.tool,
      name: 'Tool - Default Lifecycle',
      lifecycleType: 'Free',
      definition: withLayout(TOOL_LIFECYCLE_DEFINITION),
      // v2: toolStatus absorbed — Available/In Use replace Active. v3: layout.
      // v4: top-to-bottom layout.
      version: 4,
    },
    link: {
      itemType: 'Tool',
      lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.tool,
    },
  },
  {
    lifecycle: {
      id: MANUFACTURING_LIFECYCLE_IDS.physicalPart,
      name: 'Physical Part - Default Lifecycle',
      lifecycleType: 'Free',
      definition: withLayout(PHYSICAL_PART_LIFECYCLE_DEFINITION),
      // v3: top-to-bottom layout
      version: 3,
    },
    link: {
      itemType: 'PhysicalPart',
      lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.physicalPart,
    },
  },
  {
    lifecycle: {
      id: MANUFACTURING_LIFECYCLE_IDS.workOrder,
      name: 'Work Order - Default Lifecycle',
      lifecycleType: 'Free',
      definition: withLayout(WORK_ORDER_LIFECYCLE_DEFINITION),
      // v2: Complete/Cancelled declare finalKind (traveler gate keys on it).
      // v3: layout. v4: top-to-bottom layout.
      version: 4,
    },
    link: {
      itemType: 'WorkOrder',
      lifecycleDefinitionId: MANUFACTURING_LIFECYCLE_IDS.workOrder,
    },
  },
]
