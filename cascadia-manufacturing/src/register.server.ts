// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { FreeTransitionTarget } from '@/lifecycles/free-transition-hooks'
import mbom from '@/server/routes/mbom'
import partWorkInstructions from '@/server/routes/part-work-instructions'
import physicalParts from '@/server/routes/physical-parts'
import { PHYSICAL_PARTS_MOUNT } from '@/server/mount-points'
import tools from '@/server/routes/tools'
import workInstructions from '@/server/routes/work-instructions'
import workOrders from '@/server/routes/work-orders'
import { registerComputedReadKeys } from '@/api/item-read-echo'
import { mountRoutes, registerRoutes } from '@/api/route-registry'
import { registerItemUpdateSchema } from '@/api/schemas'
import { registerManufacturingAccess } from '@/auth/manufacturing-access'
import { registerManufacturingBodyGates } from '@/auth/manufacturing-body-gates'
import { NotFoundError, ValidationError } from '@/errors'
import { registerWiChangeAlertExtension } from '@/extensions/wi-change-alerts'
import { registerItemCreatePreparer } from '@/items/create-preparers'
import { registerDefaultLifecycle } from '@/items/default-lifecycles'
import { registerToolEnrichment } from '@/items/enrichment/tool-enrichment'
import { ItemService } from '@/items/services/ItemService'
import { wiPartChangedConfig } from '@/jobs/definitions/workinstruction/config'
import { wiPartChangedHandler } from '@/jobs/node-handlers/workinstruction'
import { JobTypeRegistry } from '@/jobs/registry'
import { registerFreeTransitionHook } from '@/lifecycles/free-transition-hooks'
import {
  physicalPartItemUpdateSchema,
  toolUpdateSchema,
  workInstructionUpdateSchema,
  workOrderItemUpdateSchema,
} from '@/manufacturing/api-schemas'
import {
  MANUFACTURING_MODULE,
  defineManufacturing,
} from '@/manufacturing/definitions'
import { MANUFACTURING_LIFECYCLES } from '@/manufacturing/lifecycles'
import { isModuleEnabled } from '@/modules/enablement'
import { EBOM_SOURCE_RELATIONSHIP, MbomService } from '@/services/MbomService'
import { WorkOrderInstructionService } from '@/services/WorkOrderInstructionService'
import { registerDraftFollower } from '@/services/first-release'
import { followManufacturedDrafts } from '@/services/manufacturing-first-release'
import { registerManufacturingGraph } from '@/services/manufacturing-graph'
import { registerManufacturingThread } from '@/services/manufacturing-thread'
import { registerMergedDesignObserver } from '@/services/merge-observers'
import { registerImpactRule } from '@/services/thread-lanes'
// Side effects: each registers its type handler — the table an item of the
// type keeps its own columns in — and the module's domain events.
import '@/items/type-handlers/work-instruction'
import '@/items/type-handlers/tool'
import '@/items/type-handlers/physical-part'
import '@/items/type-handlers/work-order'
import '@/events/definitions/work-orders'

/** A state that closes a work order as built, by its own flags. */
function completes(state: FreeTransitionTarget): boolean {
  return state.isFinal === true && state.finalKind === 'complete'
}

let dataDone = false

/**
 * The module's data layer: what it takes to hold, copy, authorize and
 * transition an item of its types, and what it contributes to reads core
 * owns (the digital thread, the item graph, impact analysis). Registered on
 * every deployment, including one that has the module switched off — data
 * created while it was on is still there, and core's own visibility filter
 * is what hides it.
 *
 * Every gate lives here rather than with the routes for one reason: a gate
 * registered only where the surface is mounted would not exist for a caller
 * that reaches the same write another way.
 */
export function registerManufacturingData(): void {
  if (dataDone) return
  dataDone = true

  defineManufacturing()
  registerItemUpdateSchema('WorkInstruction', workInstructionUpdateSchema)
  registerItemUpdateSchema('Tool', toolUpdateSchema)
  registerItemUpdateSchema('WorkOrder', workOrderItemUpdateSchema)
  registerItemUpdateSchema('PhysicalPart', physicalPartItemUpdateSchema)
  for (const { lifecycle, link } of MANUFACTURING_LIFECYCLES) {
    registerDefaultLifecycle(lifecycle, link)
  }
  JobTypeRegistry.register(wiPartChangedConfig)

  // Who may reach a work order or a physical part: neither carries a design
  // of its own, so each brings its rule to the by-id gate and the list
  // predicate alike.
  registerManufacturingAccess()
  // ...and what its items may name: a part, a program, a lineage.
  registerManufacturingBodyGates()

  // `GET /work-instructions/:id` inlines the steps, which have their own
  // endpoints; the edit form spreads the whole read into its values.
  registerComputedReadKeys('WorkInstruction', ['steps'])

  // A work instruction has no design of its own — it borrows the one its
  // output part lives in, so parametric blocks, MBOM inheritance and part
  // lookups all resolve in the right design.
  registerItemCreatePreparer('WorkInstruction', async (itemData) => {
    if (!itemData.outputPartId) {
      throw new ValidationError(
        'outputPartId is required: a work instruction must name the part it builds',
      )
    }
    const outputPart = await ItemService.findById(itemData.outputPartId)
    if (!outputPart || outputPart.itemType !== 'Part') {
      throw new NotFoundError('Part', itemData.outputPartId)
    }
    if (!outputPart.designId) {
      throw new ValidationError(
        `Part ${outputPart.itemNumber} is not in a design and cannot be a work instruction's output part`,
      )
    }
    itemData.designId = outputPart.designId
  })

  // Work orders carry completion semantics no other Free type has: the
  // traveler gates entry into a `finalKind: 'complete'` state, and
  // completedAt is stamped on the way in. Entering the state stamps it;
  // re-asserting a goal the order already holds writes only to repair a
  // stamp that is missing, never to slide the completion time of a record
  // that is already closed. completedAt is a work_orders type field, not
  // lifecycle-controlled, which is why it is its own write.
  registerFreeTransitionHook('WorkOrder', {
    before: async ({ itemId, targetState }) => {
      if (completes(targetState)) {
        await WorkOrderInstructionService.assertReadyForCompletion(itemId)
      }
    },
    settled: async ({ itemId, item, targetState, userId, alreadyThere }) => {
      const stamped = (item as { completedAt?: Date | null }).completedAt
      if (completes(targetState) && !(alreadyThere && stamped)) {
        await ItemService.update(
          itemId,
          { completedAt: new Date() } as never,
          userId,
        )
      }
    },
  })

  // A released engineering change is news to every MBOM derived from the
  // design it landed in; their owners accept or defer each change on their
  // own schedule.
  registerMergedDesignObserver({
    name: 'manufacturing.derived-mboms',
    afterMerge: ({ designId, mergeCommitId, changeOrderId, changedItems }) =>
      MbomService.notifyDerivedMboms(
        designId,
        mergeCommitId,
        changeOrderId,
        changedItems,
      ),
  })
  // ...and to every work instruction that references a part it touched.
  registerWiChangeAlertExtension()
  // An order, an instruction or a unit that names a part before its first
  // release is about the part, and names the released version from then on.
  registerDraftFollower(followManufacturedDrafts)

  // The thread's manufacturing and physical lanes, the graph's derived
  // edges, and the edge impact analysis follows from an engineering item to
  // the manufacturing item derived from it.
  registerManufacturingThread()
  registerManufacturingGraph()
  registerImpactRule(EBOM_SOURCE_RELATIONSHIP, {
    reason: 'Manufacturing BOM derived from this engineering item',
    requiredAction: {
      revision: 'Update MBOM derivation to new revision',
      obsolescence: 'Re-derive MBOM from replacement item',
    },
  })
}

let workerDone = false

/**
 * The module's job handlers. Called only where jobs run: the jobs worker's
 * composition root.
 */
export function registerManufacturingWorker(): void {
  if (workerDone) return
  workerDone = true
  JobTypeRegistry.registerHandler(wiPartChangedHandler)
}

let done = false

/**
 * Attach the module to core. Idempotent; call before the app is imported.
 *
 * The data layer always; the API only where the deployment runs the module.
 * Switched off, its routes are never mounted, so there is nothing to refuse.
 */
export function registerManufacturing(): void {
  if (done) return
  done = true

  registerManufacturingData()
  if (!isModuleEnabled(MANUFACTURING_MODULE)) return

  // What a new Tool's fields can be read from: a product page or a photo.
  // A surface — switched off, the endpoint stops offering a type nobody can
  // create — and read while the items router is first evaluated.
  registerToolEnrichment()

  registerRoutes('api-root', '/api/v1/work-instructions', workInstructions)
  registerRoutes('api-root', '/api/v1/work-orders', workOrders)
  // Deferred: this router is a mount point itself, and what other modules
  // keep on a physical part is registered by the composition root, which
  // may run after this.
  registerRoutes('api-root', '/api/v1/physical-parts', () => {
    mountRoutes(physicalParts, PHYSICAL_PARTS_MOUNT)
    return physicalParts
  })
  registerRoutes('api-root', '/api/v1/tools', tools)
  registerRoutes('api-root', '/api/v1/mbom', mbom)
  registerRoutes('parts', '/', partWorkInstructions)
}

/** Reset the once-guards. Tests only. */
export function resetManufacturingRegistration(): void {
  done = false
  dataDone = false
  workerDone = false
}
