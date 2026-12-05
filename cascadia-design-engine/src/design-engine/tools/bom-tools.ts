// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * BOM Stage Tools
 *
 * Tools available to the LLM during the BOM generation stage.
 */

import { toolDefinition } from '@tanstack/ai'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import {
  computeMechanismPreview,
  getMechanismRoles,
  validateMechanismParameters,
} from '../validation/mechanism-schemas'
import {
  decodeEntities,
  decodeEntitiesMaybe,
  toolErrorMessage,
} from './tool-utils'
import type { ToolContext } from '@/ai/tools/permission-wrapper'
import type {
  BomDraft,
  BomNodeDraft,
  BomRejectionEntry,
  MechanismType,
  ProposedPart,
} from '../types'
import {
  getBomHandler,
  getItemDetailsHandler,
  searchItemsHandler,
} from '@/ai/tools/handlers'
import { db } from '@/db'
import { designs, items } from '@/db/schema'
import { CatalogService } from '@/services/CatalogService'

interface BomBuildState {
  nodes: Map<string, BomNodeDraft>
  proposedParts: Array<ProposedPart>
  rootTempId: string | null
  changeVersion: number
}

/**
 * A fixed-length numeric vector.
 *
 * `z.tuple()` serializes to draft-07's array-form `items`, but Anthropic
 * requires tool schemas to be valid JSON Schema draft 2020-12, where `items`
 * must be a single schema. A tuple therefore makes the whole request 400, and
 * the adapter reports that as an `error` stream chunk rather than throwing. A
 * length-constrained array describes the same shape and is valid in both drafts.
 */
const numericVector = (length: number, description: string) =>
  z.array(z.number()).length(length).describe(description)

/**
 * Manufacturing constraints derived from an assigned tool's capabilities.
 * Shared by `propose_new_part` and `assign_manufacturing` so the two cannot drift.
 */
const manufacturingConstraintsSchema = z.object({
  process: z.string().describe('Manufacturing process matching tool subtype'),
  toolReference: z.string().describe('SessionTool.id'),
  fdm: z
    .object({
      buildVolume: numericVector(3, 'Build volume [x, y, z] in mm'),
      nozzleDiameter: z.number(),
      layerHeight: z.number(),
      material: z.string(),
      needsSupports: z.boolean(),
      segmentation: z
        .object({
          needed: z.boolean(),
          maxSegmentSize: numericVector(3, 'Max segment size [x, y, z] in mm'),
          jointType: z.enum([
            'dovetail',
            'pin_slot',
            'bolt_through',
            'tongue_groove',
            'glue_face',
          ]),
          overlapLength: z.number().optional(),
          alignmentFeatures: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
  laserCut: z
    .object({
      bedSize: numericVector(2, 'Bed size [x, y] in mm'),
      material: z.string(),
      thickness: z.number(),
      requiresNesting: z.boolean(),
    })
    .optional(),
  cnc: z
    .object({
      workVolume: numericVector(3, 'Work volume [x, y, z] in mm'),
      material: z.string(),
      minToolDiameter: z.number(),
      axes: z.number(),
    })
    .optional(),
  manualCut: z
    .object({
      toolReference: z.string(),
      maxCutWidth: z.number().optional(),
      maxCutDepth: z.number().optional(),
      cutTypes: z.array(z.string()),
    })
    .optional(),
  outsourced: z.boolean().optional(),
  outsourceNotes: z.string().optional(),
})

/**
 * Why an existing item cannot be reused as a BOM line, or null when it can.
 * Mirrors `ItemRelationshipService`'s rule for BOM targets: the part must
 * belong to the design being built or to a Library design.
 */
export async function reuseRefusal(
  existingItemId: string,
  sessionDesignId: string | undefined,
): Promise<string | null> {
  if (!UUID_PATTERN.test(existingItemId)) {
    return `"${existingItemId}" is not an item id. Pass the id from search_parts, or use propose_new_part.`
  }
  const [item] = await db
    .select({
      itemNumber: items.itemNumber,
      itemType: items.itemType,
      designId: items.designId,
    })
    .from(items)
    .where(eq(items.id, existingItemId))
    .limit(1)
  if (!item) {
    return `No item with id ${existingItemId} exists. Use propose_new_part instead.`
  }
  if (item.itemType !== 'Part') {
    return `${item.itemNumber} is a ${item.itemType}, not a Part, and cannot be a BOM line.`
  }
  if (item.designId && item.designId === sessionDesignId) return null
  if (item.designId) {
    const [design] = await db
      .select({ designType: designs.designType, name: designs.name })
      .from(designs)
      .where(eq(designs.id, item.designId))
      .limit(1)
    if (design?.designType === 'Library') return null
    return `${item.itemNumber} belongs to another design ("${design?.name ?? 'unknown'}"), not to a library, so it cannot be used in this BOM. Propose it as a new part with propose_new_part (for a purchased component, look it up in the component catalog).`
  }
  return `${item.itemNumber} is not in a library design and cannot be reused here. Use propose_new_part.`
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function createBomTools(
  context: ToolContext,
  state: BomBuildState,
  onUpdate: (bom: BomDraft) => void,
  onClarification: (
    questionId: string,
    question: string,
    options?: Array<string>,
    multiSelect?: boolean,
  ) => void,
  rejectedParts?: Array<BomRejectionEntry>,
  // Once the stage has spent its clarification budget it withholds this tool so
  // the model can no longer stall by asking more questions — it must propose.
  options?: { allowClarification?: boolean },
) {
  /**
   * The user accepted this node's previous content — any AI mutation makes
   * that acceptance stale, so the node goes back to needing review.
   */
  function markNeedsReview(node: BomNodeDraft): void {
    if (node.reviewStatus === 'accepted' || node.reviewStatus === 'edited') {
      node.reviewStatus = 'proposed'
    }
  }
  const searchParts = toolDefinition({
    name: 'search_parts',
    description:
      'Search for existing parts in the PLM system to reuse in the BOM.',
    inputSchema: z.object({
      query: z.string().describe('Search query'),
      itemType: z
        .enum(['Part', 'Document', 'Requirement'])
        .optional()
        .describe('Filter by type'),
      limit: z.number().optional(),
    }),
    outputSchema: z.object({
      items: z.array(z.record(z.string(), z.unknown())),
      total: z.number(),
      error: z.string().optional(),
    }),
  }).server(async (input) => {
    try {
      return await searchItemsHandler(
        {
          query: input.query,
          itemType: input.itemType,
          limit: input.limit ?? 10,
        },
        context,
      )
    } catch (err) {
      return { items: [], total: 0, error: toolErrorMessage(err) }
    }
  })

  const lookupComponentCatalog = toolDefinition({
    name: 'lookup_component_catalog',
    description:
      'Search the component catalog for real, purchasable components and raw stock materials ' +
      'with specs, pricing, and sourcing info. Use for Purchase parts when no existing PLM library part ' +
      'matches via search_parts. Include specific specs in the query for best results ' +
      '(e.g., "NEMA 17 stepper 5mm shaft", "M3 socket head cap screw 12mm", "2020 T-slot extrusion").',
    inputSchema: z.object({
      query: z.string().describe('Natural language search query'),
      category: z
        .string()
        .optional()
        .describe(
          'Category slug to narrow results (e.g., "fasteners", "motors", "linear-motion", "raw-stock")',
        ),
      entryType: z
        .enum(['component', 'raw_stock'])
        .optional()
        .describe(
          'Filter by entry type. Use "raw_stock" for extrusions, sheet metal, rod stock, etc.',
        ),
      limit: z.number().optional().describe('Max results (default 5)'),
    }),
    outputSchema: z.object({
      results: z.array(z.record(z.string(), z.unknown())),
      total: z.number(),
      message: z.string().optional(),
      error: z.string().optional(),
    }),
  }).server(async (input) => {
    try {
      const { results, total } = await CatalogService.search(input.query, {
        categorySlug: input.category,
        entryType: input.entryType,
        limit: input.limit ?? 5,
      })

      if (results.length === 0) {
        return {
          results: [],
          total: 0,
          message:
            'No catalog matches found. Propose the part with your best knowledge of specs ' +
            'and set requiresManualSourcing = true so engineers can source it manually.',
        }
      }

      return {
        results: results as unknown as Array<Record<string, unknown>>,
        total,
      }
    } catch (err) {
      return { results: [], total: 0, error: toolErrorMessage(err) }
    }
  })

  const getExistingBom = toolDefinition({
    name: 'get_existing_bom',
    description: 'Get the BOM of an existing part to understand its structure.',
    inputSchema: z.object({
      itemId: z.string().describe('Item ID to get BOM for'),
      depth: z.number().optional().describe('Max depth (default 1)'),
    }),
    outputSchema: z.record(z.string(), z.unknown()),
  }).server(async (input) => {
    try {
      return await getBomHandler(
        { itemId: input.itemId, depth: input.depth },
        context,
      )
    } catch (err) {
      return { error: toolErrorMessage(err) }
    }
  })

  const getItemDetails = toolDefinition({
    name: 'get_item_details',
    description: 'Get full details of a specific item.',
    inputSchema: z.object({
      id: z.string().describe('Item ID'),
    }),
    outputSchema: z.record(z.string(), z.unknown()),
  }).server(async (input) => {
    try {
      return await getItemDetailsHandler({ id: input.id }, context)
    } catch (err) {
      return { error: toolErrorMessage(err) }
    }
  })

  const proposeNewPart = toolDefinition({
    name: 'propose_new_part',
    description:
      'Propose a new part that needs to be created. Use this when no suitable existing part is found.',
    inputSchema: z.object({
      name: z.string().describe('Part name'),
      description: z.string().describe('Part description'),
      partType: z
        .enum(['Manufacture', 'Purchase', 'Software', 'Phantom'])
        .describe('Part type classification'),
      material: z.string().optional().describe('Material'),
      estimatedCost: z.number().optional().describe('Estimated cost'),
      rationale: z.string().describe('Why this part is needed'),
      satisfiesRequirements: z
        .array(z.string())
        .describe('Requirement tempIds this part satisfies'),
      quantity: z.number().default(1).describe('Quantity in parent assembly'),
      findNumber: z.number().optional().describe('Find number in assembly'),
      parentTempId: z
        .string()
        .optional()
        .describe(
          'Parent BOM node tempId. Every node except the root MUST specify a parent.',
        ),
      parametricSpec: z
        .object({
          shapeTemplate: z.enum([
            'bushing',
            'spacer',
            'tube',
            'plate',
            'plate_with_holes',
            'block',
            'bracket_l',
            'bracket_u',
            'extrusion_rectangular',
            'extrusion_circular',
          ]),
          parameters: z.record(z.string(), z.number()),
          units: z.enum(['mm', 'in']),
        })
        .optional()
        .describe(
          'If this is a simple geometric part matching one of the available shape templates, ' +
            'provide the parametric spec for instant STEP generation. ' +
            'Omit for complex parts that need an AI-written FreeCAD script.',
        ),
      catalogComponentId: z
        .string()
        .uuid()
        .optional()
        .describe(
          'ID from lookup_component_catalog if this part matches a catalog entry. ' +
            'Populates the PLM part with real specs during materialization.',
        ),
      requiresManualSourcing: z
        .boolean()
        .optional()
        .describe(
          'Set true if no catalog or library match was found and manual sourcing is needed.',
        ),
      selectedStockSize: z
        .string()
        .optional()
        .describe(
          'For raw_stock catalog entries, the label of the selected stock size (e.g., "500mm").',
        ),
      assignedToolId: z
        .string()
        .optional()
        .describe(
          'SessionTool.id from the session toolset. Assigns this tool as the manufacturing method.',
        ),
      manufacturingConstraints: manufacturingConstraintsSchema
        .optional()
        .describe(
          'Manufacturing constraints derived from the assigned tool capabilities. Required for Manufacture parts when a session toolset exists.',
        ),
      cadGenerationHint: z
        .string()
        .optional()
        .describe(
          'Detailed geometry description for CAD generation (3-8 sentences with exact dimensions, features, mating references). ' +
            'Required for every Manufacture part.',
        ),
      overrideRejection: z
        .boolean()
        .optional()
        .describe(
          'Set true ONLY when the user has explicitly asked to bring back a part they previously rejected.',
        ),
    }),
    outputSchema: z.object({
      tempId: z.string(),
      rejectedByUser: z.boolean().optional(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    // Models sometimes HTML-escape plain text ("Frame &amp; Chassis Assembly");
    // decode before storing so the name/text is clean in the BOM table and on
    // the materialized PLM item.
    const name = decodeEntities(input.name)
    const description = decodeEntities(input.description)
    const rationale = decodeEntities(input.rationale)
    const cadGenerationHint = decodeEntitiesMaybe(input.cadGenerationHint)

    // Structural dedup: same name under the same parent → return the existing
    // node instead of adding a duplicate (guards re-proposes on resume).
    const normalizedName = name.trim().toLowerCase()
    const duplicate = siblingsFor(input.parentTempId).find(
      (n) => n.name.trim().toLowerCase() === normalizedName,
    )
    if (duplicate) return { tempId: duplicate.tempId }

    // The user rejected a part with this name — refuse the re-propose unless
    // explicitly overridden on the user's behalf.
    const tombstone = rejectedParts?.find(
      (r) => r.name.trim().toLowerCase() === normalizedName,
    )
    if (tombstone && !input.overrideRejection) {
      return {
        tempId: '',
        rejectedByUser: true,
        message: `The user rejected "${tombstone.name}"${tombstone.reason ? ` (reason: ${tombstone.reason})` : ''} — do not re-propose it. If the user's latest guidance explicitly asks for it again, retry with overrideRejection: true.`,
      }
    }

    const tempId = crypto.randomUUID()

    const proposedPart: ProposedPart = {
      tempId,
      name,
      description,
      partType: input.partType,
      material: input.material,
      estimatedCost: input.estimatedCost,
      rationale,
      satisfiesRequirements: input.satisfiesRequirements,
      parametricSpec: input.parametricSpec,
      catalogComponentId: input.catalogComponentId,
      requiresManualSourcing: input.requiresManualSourcing,
      selectedStockSize: input.selectedStockSize,
      assignedToolId: input.assignedToolId,
      manufacturingConstraints: input.manufacturingConstraints as any,
      cadGenerationHint,
    }
    state.proposedParts.push(proposedPart)

    const bomNode: BomNodeDraft = {
      tempId,
      name,
      isNew: true,
      quantity: input.quantity ?? 1,
      findNumber: input.findNumber,
      children: [],
      requirementTempIds: input.satisfiesRequirements,
      partType: input.partType,
      material: input.material,
      rationale,
      confidence: 0.8,
      reviewStatus: 'proposed',
      parametricSpec: input.parametricSpec,
      catalogComponentId: input.catalogComponentId,
      requiresManualSourcing: input.requiresManualSourcing,
      selectedStockSize: input.selectedStockSize,
      assignedToolId: input.assignedToolId,
      manufacturingConstraints: input.manufacturingConstraints as any,
      cadGenerationHint,
    }
    state.nodes.set(tempId, bomNode)

    // Auto-link to parent if provided
    if (input.parentTempId) {
      const parent = state.nodes.get(input.parentTempId)
      if (parent) {
        parent.children.push(bomNode)
      }
    }

    // First node becomes root only if no parent specified
    if (!state.rootTempId && !input.parentTempId) {
      state.rootTempId = tempId
    }

    rebuildAndNotify()
    return { tempId }
  })

  const addExistingToBom = toolDefinition({
    name: 'add_existing_to_bom',
    description:
      'Add an existing item from the PLM system to the BOM structure.',
    inputSchema: z.object({
      existingItemId: z.string().describe('Existing item ID'),
      existingItemNumber: z.string().optional().describe('Item number'),
      name: z.string().describe('Display name'),
      quantity: z.number().default(1),
      findNumber: z.number().optional(),
      requirementTempIds: z
        .array(z.string())
        .optional()
        .describe('Linked requirement tempIds'),
      parentTempId: z
        .string()
        .optional()
        .describe(
          'Parent BOM node tempId. Every node except the root MUST specify a parent.',
        ),
    }),
    outputSchema: z.object({
      tempId: z.string().optional(),
      error: z.string().optional(),
    }),
  }).server(async (input) => {
    // Only a part that a BOM line may actually point at. PLM allows a BOM
    // target in the same design or in a Library design and nothing else; the
    // search tools return parts from every design the user can see, and
    // accepting one here produced a BOM that passed review and then failed
    // materialization outright ("BOM relationships are limited to the source
    // design and libraries"), with no way for the user to repair it.
    const refusal = await reuseRefusal(input.existingItemId, context.designId)
    if (refusal) return { error: refusal }

    // Structural dedup: same existing item under the same parent → return the
    // existing node instead of adding a duplicate (guards re-adds on resume).
    const duplicate = siblingsFor(input.parentTempId).find(
      (n) => n.existingItemId === input.existingItemId,
    )
    if (duplicate) return { tempId: duplicate.tempId }

    const tempId = crypto.randomUUID()
    const bomNode: BomNodeDraft = {
      tempId,
      name: decodeEntities(input.name),
      existingItemId: input.existingItemId,
      existingItemNumber: input.existingItemNumber,
      isNew: false,
      quantity: input.quantity ?? 1,
      findNumber: input.findNumber,
      children: [],
      requirementTempIds: input.requirementTempIds ?? [],
      rationale: 'Existing part reused from library',
      confidence: 1.0,
      reviewStatus: 'proposed',
    }
    state.nodes.set(tempId, bomNode)

    // Auto-link to parent if provided
    if (input.parentTempId) {
      const parent = state.nodes.get(input.parentTempId)
      if (parent) {
        parent.children.push(bomNode)
      }
    }

    // First node becomes root only if no parent specified
    if (!state.rootTempId && !input.parentTempId) {
      state.rootTempId = tempId
    }

    rebuildAndNotify()
    return { tempId }
  })

  const setBomParent = toolDefinition({
    name: 'set_bom_parent',
    description:
      'Set a parent-child relationship in the BOM tree. The child will be nested under the parent.',
    inputSchema: z.object({
      parentTempId: z.string().describe('Parent BOM node tempId'),
      childTempId: z.string().describe('Child BOM node tempId'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
    }),
  }).server((input) => {
    const parent = state.nodes.get(input.parentTempId)
    const child = state.nodes.get(input.childTempId)
    if (!parent || !child) return { success: false }

    // Remove child from any existing parent
    for (const node of state.nodes.values()) {
      node.children = node.children.filter(
        (c) => c.tempId !== input.childTempId,
      )
    }

    parent.children.push(child)
    markNeedsReview(child)
    rebuildAndNotify()
    return { success: true }
  })

  const linkRequirementToPart = toolDefinition({
    name: 'link_requirement_to_part',
    description:
      'Link a requirement to a BOM node to track requirements coverage.',
    inputSchema: z.object({
      requirementTempId: z.string().describe('Requirement tempId'),
      tempId: z.string().describe('BOM node tempId'),
    }),
    outputSchema: z.object({
      linked: z.boolean(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) return { linked: false }

    if (!node.requirementTempIds.includes(input.requirementTempId)) {
      node.requirementTempIds.push(input.requirementTempId)
      markNeedsReview(node)
    }
    rebuildAndNotify()
    return { linked: true }
  })

  const askBomClarification = toolDefinition({
    name: 'ask_bom_clarification',
    description:
      'Ask the user for clarification about the BOM structure. ALWAYS provide `options` when the answer is a known choice from a finite set. Set `multiSelect: true` when more than one option can apply ("select all that apply").',
    inputSchema: z.object({
      question: z
        .string()
        .describe(
          'The question to ask the user. Keep it concise — options are rendered separately, so do not embed an inline list of choices in the question text.',
        ),
      options: z
        .array(z.string())
        .optional()
        .describe(
          'Suggested answers, presented as buttons or checkboxes. Provide these whenever the answer is a known choice from a finite set.',
        ),
      multiSelect: z
        .boolean()
        .optional()
        .describe(
          'True when the user can pick more than one option ("select all that apply"). Defaults to false (single choice).',
        ),
    }),
    outputSchema: z.object({
      acknowledged: z.boolean(),
    }),
  }).server((input) => {
    const questionId = crypto.randomUUID()
    onClarification(
      questionId,
      input.question,
      input.options,
      input.multiSelect,
    )
    return { acknowledged: true }
  })

  const setPartInterfaces = toolDefinition({
    name: 'set_part_interfaces',
    description:
      'Set mechanical interface definitions on a Manufacture part for CAD generation. Interfaces describe connection features like mounting holes, mating faces, shafts, etc.',
    inputSchema: z.object({
      tempId: z.string().describe('BOM node tempId'),
      interfaces: z.array(
        z.object({
          id: z.string().describe('Unique interface ID within this part'),
          description: z
            .string()
            .describe('Human-readable description of the interface'),
          mateType: z.enum([
            'coaxial',
            'coincident',
            'concentric',
            'insert',
            'parallel_offset',
            'tangent',
            'fixed_offset',
          ]),
          geometry: z.object({
            shape: z.enum([
              'circular',
              'rectangular',
              'linear',
              'planar',
              'cylindrical',
            ]),
            nominalDimensions: z
              .record(z.string(), z.number())
              .describe(
                'Key-value pairs of dimension names to values, e.g. { diameter: 6, depth: 12 }',
              ),
            units: z.enum(['mm', 'in']),
            count: z.number().optional(),
            patternType: z
              .enum(['linear', 'circular', 'rectangular_grid'])
              .optional(),
            patternSpacing: z.number().optional(),
          }),
          locationHint: z
            .string()
            .describe('Where on the part this interface is located'),
        }),
      ),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      interfaceCount: z.number(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) return { success: false, interfaceCount: 0 }

    node.interfaces = input.interfaces
    markNeedsReview(node)
    rebuildAndNotify()
    return { success: true, interfaceCount: input.interfaces.length }
  })

  const setAssemblyInterfaceMappings = toolDefinition({
    name: 'set_assembly_interface_mappings',
    description:
      'Set interface mappings on an assembly node describing how its children connect to each other.',
    inputSchema: z.object({
      tempId: z.string().describe('Assembly BOM node tempId'),
      mappings: z.array(
        z.object({
          id: z.string().describe('Unique mapping ID within this assembly'),
          partATempId: z.string().describe('First child part tempId'),
          interfaceAId: z.string().describe('Interface ID on part A'),
          partBTempId: z.string().describe('Second child part tempId'),
          interfaceBId: z.string().describe('Interface ID on part B'),
          mateType: z.enum([
            'coaxial',
            'coincident',
            'concentric',
            'insert',
            'parallel_offset',
            'tangent',
            'fixed_offset',
          ]),
          positioningIntent: z
            .string()
            .describe(
              'Natural-language description of how the parts are positioned',
            ),
        }),
      ),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      mappingCount: z.number(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) return { success: false, mappingCount: 0 }

    // Validate that all referenced parts are direct children of this assembly
    const childTempIds = new Set(node.children.map((c) => c.tempId))
    const invalidRefs: Array<string> = []
    for (const m of input.mappings) {
      if (!childTempIds.has(m.partATempId)) invalidRefs.push(m.partATempId)
      if (!childTempIds.has(m.partBTempId)) invalidRefs.push(m.partBTempId)
    }

    if (invalidRefs.length > 0) {
      const childList = node.children
        .map((c) => `  - "${c.name}" (${c.tempId})`)
        .join('\n')
      return {
        success: false,
        mappingCount: 0,
        error: `Some referenced parts are not direct children of "${node.name}". Invalid tempIds: ${[...new Set(invalidRefs)].join(', ')}. Direct children are:\n${childList}\n\nOnly reference direct children of this assembly. Cross-assembly connections should be set on the parent assembly that contains both sub-assemblies.`,
      } as any
    }

    node.interfaceMappings = input.mappings
    markNeedsReview(node)
    rebuildAndNotify()
    return { success: true, mappingCount: input.mappings.length }
  })

  const assignManufacturing = toolDefinition({
    name: 'assign_manufacturing',
    description:
      'Assign manufacturing data to an existing BOM node. Use this to set the assigned tool, manufacturing constraints, and CAD generation hint on a Manufacture part that was already proposed.',
    inputSchema: z.object({
      tempId: z.string().describe('BOM node tempId to update'),
      assignedToolId: z
        .string()
        .optional()
        .describe(
          'SessionTool.id from the session toolset. Omit to leave the current assignment unchanged (e.g. when only adding a cadGenerationHint).',
        ),
      manufacturingConstraints: manufacturingConstraintsSchema
        .optional()
        .describe('Manufacturing constraints from the assigned tool'),
      cadGenerationHint: z
        .string()
        .optional()
        .describe(
          'Detailed geometry description (3-8 sentences with exact mm dimensions, features, mating references)',
        ),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) {
      return { success: false, message: `Node ${input.tempId} not found` }
    }

    // Optional: a session with no toolset still needs geometry hints, and
    // requiring a tool id here made the hint unwritable without one.
    if (input.assignedToolId) node.assignedToolId = input.assignedToolId
    if (input.manufacturingConstraints) {
      node.manufacturingConstraints = input.manufacturingConstraints as any
    }
    if (input.cadGenerationHint) {
      node.cadGenerationHint = input.cadGenerationHint
    }

    markNeedsReview(node)
    rebuildAndNotify()
    return { success: true }
  })

  const applyMechanismTemplate = toolDefinition({
    name: 'apply_mechanism_template',
    description:
      'Apply a parametric mechanism template to an assembly node. This generates dimensionally accurate, coordinated geometry for mechanical systems like gear trains. The child parts must already exist (created via propose_new_part). Do NOT set parametricSpec on mechanism children — the mechanism template handles their geometry.',
    inputSchema: z.object({
      tempId: z
        .string()
        .describe('Assembly/Phantom BOM node tempId (the parent)'),
      mechanismType: z
        .enum(['rack_and_pinion'] as [MechanismType])
        .describe('Type of mechanism to generate'),
      parameters: z
        .record(z.string(), z.number())
        .describe('Engineering parameters for the mechanism'),
      units: z
        .enum(['mm', 'in'])
        .default('mm')
        .describe('Unit system for parameters'),
      partMapping: z
        .array(
          z.object({
            role: z.string().describe('Role name (e.g., "rack", "pinion")'),
            childTempId: z
              .string()
              .describe('tempId of the child BOM node for this role'),
          }),
        )
        .describe('Maps mechanism output roles to child part tempIds'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      message: z.string().optional(),
      computedMetadata: z.record(z.string(), z.unknown()).optional(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) {
      return { success: false, message: `Node ${input.tempId} not found` }
    }

    // Validate children exist and are direct children of this node
    for (const mapping of input.partMapping) {
      const child = state.nodes.get(mapping.childTempId)
      if (!child) {
        return {
          success: false,
          message: `Child node ${mapping.childTempId} (role: ${mapping.role}) not found. Create parts with propose_new_part first.`,
        }
      }
      const isDirectChild = node.children.some(
        (c) => c.tempId === mapping.childTempId,
      )
      if (!isDirectChild) {
        return {
          success: false,
          message: `Node ${mapping.childTempId} (role: ${mapping.role}) is not a direct child of ${input.tempId}. Only direct children can be mapped.`,
        }
      }
    }

    // Validate mechanism parameters (hard reject on failure)
    const validation = validateMechanismParameters(
      input.mechanismType,
      input.parameters,
    )
    if (!validation.valid) {
      return {
        success: false,
        message: `Invalid mechanism parameters: ${validation.error}`,
      }
    }

    // Validate roles match the mechanism type
    const expectedRoles = getMechanismRoles(input.mechanismType)
    if (!expectedRoles) {
      return {
        success: false,
        message: `Unknown mechanism type: ${input.mechanismType}`,
      }
    }
    const providedRoles = input.partMapping.map((m) => m.role).sort()
    const expected = [...expectedRoles].sort()
    if (
      providedRoles.length !== expected.length ||
      !providedRoles.every((r, i) => r === expected[i])
    ) {
      return {
        success: false,
        message: `Mechanism ${input.mechanismType} requires roles [${expected.join(', ')}], got [${providedRoles.join(', ')}]`,
      }
    }

    // Apply mechanism template to the assembly node
    node.mechanismTemplate = {
      mechanismType: input.mechanismType,
      parameters: input.parameters,
      units: input.units ?? 'mm',
      partMapping: input.partMapping.map((m) => ({
        role: m.role,
        tempId: m.childTempId,
      })),
    }
    markNeedsReview(node)

    // Compute preview metadata for LLM feedback
    const preview = computeMechanismPreview(
      input.mechanismType,
      input.parameters,
    )

    rebuildAndNotify()
    return {
      success: true,
      message: `Applied ${input.mechanismType} mechanism template. Geometry will be generated during CAD generation stage.`,
      computedMetadata: preview,
    }
  })

  function rebuildAndNotify() {
    state.changeVersion++
    const bom = buildBomDraft(state)
    onUpdate(bom)
  }

  /**
   * The sibling nodes a new node would join under `parentTempId` (or the root
   * level when no parent is given). Used for structural dedup so a re-run after
   * a resume doesn't append duplicate nodes under the same parent.
   */
  function siblingsFor(parentTempId?: string): Array<BomNodeDraft> {
    if (parentTempId) {
      const parent = state.nodes.get(parentTempId)
      return parent ? parent.children : []
    }
    const root = state.rootTempId
      ? state.nodes.get(state.rootTempId)
      : undefined
    return root ? [root] : []
  }

  // ── Revising a BOM that already exists ───────────────────────────────────
  //
  // Everything above adds. A BOM that is being revised — a variant derived
  // from a finished design, an approved correction, a comment the user left
  // on a part — also needs parts changed and taken out, and without these the
  // model could only ever propose a second part beside the one it was asked
  // to change.

  const getDraftPart = toolDefinition({
    name: 'get_draft_part',
    description:
      'Read the full definition of a part already in this BOM draft: its material, quantity, geometry description, interfaces and manufacturing constraints. Call it before revising a part, so the revision keeps what does not need to change.',
    inputSchema: z.object({
      tempId: z.string().describe('BOM node tempId'),
    }),
    outputSchema: z.object({
      found: z.boolean(),
      part: z.record(z.string(), z.unknown()).optional(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) return { found: false }
    const proposed = state.proposedParts.find((p) => p.tempId === node.tempId)
    return {
      found: true,
      part: {
        tempId: node.tempId,
        name: node.name,
        description: proposed?.description,
        partType: node.partType,
        material: node.material,
        quantity: node.quantity,
        rationale: node.rationale,
        cadGenerationHint: node.cadGenerationHint,
        parametricSpec: node.parametricSpec,
        interfaces: node.interfaces,
        manufacturingConstraints: node.manufacturingConstraints,
        catalogComponentId: node.catalogComponentId,
        requirementTempIds: node.requirementTempIds,
        children: node.children.map((c) => ({
          tempId: c.tempId,
          name: c.name,
          quantity: c.quantity,
        })),
      },
    }
  })

  const revisePart = toolDefinition({
    name: 'revise_part',
    description:
      'Change a part that is already in this BOM draft, in place. Use it when the user guidance, an approved correction or a comment asks for an existing part to change (a different material, size, quantity, geometry or name). Give only the fields that change; everything else is kept. Do NOT use it to turn a part into a different component — remove that part and propose the new one instead.',
    inputSchema: z.object({
      tempId: z.string().describe('tempId of the part to change'),
      name: z.string().optional().describe('New part name'),
      description: z.string().optional().describe('New part description'),
      material: z.string().optional().describe('New material'),
      quantity: z.number().optional().describe('New quantity in its parent'),
      cadGenerationHint: z
        .string()
        .optional()
        .describe(
          'The complete new geometry description (3-8 sentences with exact dimensions, features, mating references). It replaces the old one, so restate what stays.',
        ),
      catalogComponentId: z
        .string()
        .uuid()
        .optional()
        .describe(
          'ID from lookup_component_catalog, when the part is re-sourced',
        ),
      reason: z.string().describe('Why the part changes'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) {
      return { success: false, message: `No part ${input.tempId} in the BOM.` }
    }
    if (!node.isNew) {
      return {
        success: false,
        message: `"${node.name}" is an existing PLM item reused as it is. To use something different there, remove it and propose a new part.`,
      }
    }
    const substantive =
      input.name !== undefined ||
      input.description !== undefined ||
      input.material !== undefined ||
      input.quantity !== undefined ||
      input.cadGenerationHint !== undefined ||
      input.catalogComponentId !== undefined
    if (!substantive) {
      return {
        success: false,
        message:
          'Nothing was changed: a reason alone does not revise a part. Give the fields that change (for a geometry change, the complete new cadGenerationHint).',
      }
    }
    const name = decodeEntitiesMaybe(input.name)
    const hint = decodeEntitiesMaybe(input.cadGenerationHint)
    // Counted on the node because not everything that defines a part lives
    // on it: the description is on the proposal, and a part revised only
    // there (firmware, most often) must still read as changed downstream.
    node.definitionRevision = (node.definitionRevision ?? 0) + 1
    if (name !== undefined) node.name = name
    if (input.material !== undefined) node.material = input.material
    if (input.quantity !== undefined) node.quantity = input.quantity
    if (hint !== undefined) {
      node.cadGenerationHint = hint
      // A template spec describes the old shape; the hint now does the job.
      node.parametricSpec = undefined
    }
    if (input.catalogComponentId !== undefined) {
      node.catalogComponentId = input.catalogComponentId
    }
    node.rationale = `${node.rationale} Revised: ${decodeEntities(input.reason)}`
    const proposed = state.proposedParts.find((p) => p.tempId === node.tempId)
    if (proposed) {
      if (name !== undefined) proposed.name = name
      if (input.description !== undefined) {
        proposed.description = decodeEntities(input.description)
      }
      if (input.material !== undefined) proposed.material = input.material
      if (hint !== undefined) {
        proposed.cadGenerationHint = hint
        proposed.parametricSpec = undefined
      }
      if (input.catalogComponentId !== undefined) {
        proposed.catalogComponentId = input.catalogComponentId
      }
    }
    markNeedsReview(node)
    rebuildAndNotify()
    return { success: true }
  })

  const removePart = toolDefinition({
    name: 'remove_part',
    description:
      'Take a part out of this BOM draft, together with everything beneath it. Use it only when the user guidance or an approved correction makes the part unnecessary (for example, the engine and its clutch when a design becomes electric). The root assembly cannot be removed.',
    inputSchema: z.object({
      tempId: z.string().describe('tempId of the part to remove'),
      reason: z.string().describe('Why the part is no longer needed'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      removed: z.array(z.string()).optional(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    const node = state.nodes.get(input.tempId)
    if (!node) {
      return { success: false, message: `No part ${input.tempId} in the BOM.` }
    }
    if (input.tempId === state.rootTempId) {
      return {
        success: false,
        message: 'The root assembly cannot be removed. Revise it instead.',
      }
    }
    const parent = findParent(state, input.tempId)
    if (parent) {
      parent.children = parent.children.filter((c) => c.tempId !== input.tempId)
      markNeedsReview(parent)
    }
    const removed: Array<string> = []
    const drop = (n: BomNodeDraft) => {
      removed.push(n.name)
      state.nodes.delete(n.tempId)
      n.children.forEach(drop)
    }
    drop(node)
    const gone = new Set(removed)
    state.proposedParts = state.proposedParts.filter(
      (p) => state.nodes.has(p.tempId) || !gone.has(p.name),
    )
    // Interface mappings that named a removed child no longer mean anything.
    if (parent?.interfaceMappings) {
      parent.interfaceMappings = parent.interfaceMappings.filter(
        (m) => !JSON.stringify(m).includes(input.tempId),
      )
    }
    rebuildAndNotify()
    return { success: true, removed }
  })

  const allowClarification = options?.allowClarification ?? true

  return [
    searchParts,
    lookupComponentCatalog,
    getExistingBom,
    getItemDetails,
    getDraftPart,
    revisePart,
    removePart,
    proposeNewPart,
    addExistingToBom,
    setBomParent,
    linkRequirementToPart,
    setPartInterfaces,
    setAssemblyInterfaceMappings,
    assignManufacturing,
    applyMechanismTemplate,
    ...(allowClarification ? [askBomClarification] : []),
  ]
}

/**
 * Find the node whose `children` array contains `tempId`, or null for the root.
 */
function findParent(state: BomBuildState, tempId: string): BomNodeDraft | null {
  for (const node of state.nodes.values()) {
    if (node.children.some((c) => c.tempId === tempId)) return node
  }
  return null
}

/**
 * Merge a group of mirrored/duplicate sibling leaf parts into one line item.
 *
 * The kept node absorbs the summed quantity and the union of requirement links;
 * the merged nodes are removed from the tree, the node map, and the proposed
 * parts list. Refuses anything that isn't safe to combine — non-siblings,
 * assemblies with children, or parts of a different type — so a bad tool call
 * surfaces as an error the LLM can correct rather than corrupting the tree.
 */
export function consolidateBomNodes(
  state: BomBuildState,
  keepTempId: string,
  mergeTempIds: Array<string>,
  consolidatedName: string,
): { ok: true; quantity: number; name: string } | { ok: false; error: string } {
  const keep = state.nodes.get(keepTempId)
  if (!keep) return { ok: false, error: `Keep node ${keepTempId} not found` }

  const mergeIds = [...new Set(mergeTempIds)].filter((id) => id !== keepTempId)
  if (mergeIds.length === 0) {
    return {
      ok: false,
      error:
        'mergeTempIds must reference at least one sibling other than keepTempId',
    }
  }

  const parent = findParent(state, keepTempId)
  if (!parent) {
    return { ok: false, error: 'Cannot consolidate the root assembly' }
  }
  if (keep.children.length > 0) {
    return {
      ok: false,
      error: `"${keep.name}" has children; only leaf parts can be consolidated`,
    }
  }

  const merges: Array<BomNodeDraft> = []
  for (const id of mergeIds) {
    const node = state.nodes.get(id)
    if (!node) return { ok: false, error: `Merge node ${id} not found` }
    if (findParent(state, id) !== parent) {
      return {
        ok: false,
        error: `Part ${id} is not a sibling of ${keepTempId}; only parts under the same assembly can be consolidated`,
      }
    }
    if (node.children.length > 0) {
      return {
        ok: false,
        error: `"${node.name}" has children; only leaf parts can be consolidated`,
      }
    }
    if (node.partType !== keep.partType) {
      return {
        ok: false,
        error: `"${node.name}" (${node.partType ?? 'unknown'}) has a different part type than "${keep.name}" (${keep.partType ?? 'unknown'}) and cannot be merged`,
      }
    }
    merges.push(node)
  }

  // Sum quantities and union requirement links onto the kept node.
  keep.quantity = keep.quantity + merges.reduce((sum, n) => sum + n.quantity, 0)
  const reqs = new Set(keep.requirementTempIds)
  for (const n of merges) {
    for (const r of n.requirementTempIds) reqs.add(r)
  }
  keep.requirementTempIds = [...reqs]
  keep.name = consolidatedName

  // Drop the merged nodes from the tree, the map, and the proposed parts list.
  const mergeSet = new Set(mergeIds)
  parent.children = parent.children.filter((c) => !mergeSet.has(c.tempId))
  for (const id of mergeIds) state.nodes.delete(id)
  state.proposedParts = state.proposedParts.filter(
    (p) => !mergeSet.has(p.tempId),
  )

  return { ok: true, quantity: keep.quantity, name: keep.name }
}

/**
 * Tools for the logistical-consolidation pass. Kept separate from the main BOM
 * toolset so that pass is focused: the LLM's only lever is merging the
 * candidate mirror/duplicate groups it is shown.
 */
export function createConsolidationTools(
  state: BomBuildState,
  onUpdate: (bom: BomDraft) => void,
  onConsolidation?: (info: {
    name: string
    mergedCount: number
    quantity: number
  }) => void,
) {
  const consolidateParts = toolDefinition({
    name: 'consolidate_parts',
    description:
      'Merge mirrored or duplicate sibling parts that represent the SAME manufactured item into a single BOM line with a summed quantity. ' +
      'Use for parts that are geometrically identical or mirror images — e.g. "Longitudinal Frame Member, Left" and "Longitudinal Frame Member, Right" become "Longitudinal Frame Member" (qty 2). ' +
      'Do NOT merge parts that differ functionally (different hole patterns, handedness that cannot be flipped, different lengths or materials). When unsure, leave them separate.',
    inputSchema: z.object({
      keepTempId: z
        .string()
        .describe(
          'tempId of the sibling node to keep as the consolidated line',
        ),
      mergeTempIds: z
        .array(z.string())
        .min(1)
        .describe(
          'tempIds of the sibling nodes to fold into the kept node and remove',
        ),
      consolidatedName: z
        .string()
        .describe(
          'Generalized part name with mirror qualifiers removed (e.g. "Longitudinal Frame Member", not "Longitudinal Frame Member, Left")',
        ),
      reason: z
        .string()
        .describe('Why these parts are the same manufactured item'),
    }),
    outputSchema: z.object({
      success: z.boolean(),
      quantity: z.number().optional(),
      message: z.string().optional(),
    }),
  }).server((input) => {
    const result = consolidateBomNodes(
      state,
      input.keepTempId,
      input.mergeTempIds,
      decodeEntities(input.consolidatedName),
    )
    if (!result.ok) {
      return { success: false, message: result.error }
    }

    onConsolidation?.({
      name: result.name,
      mergedCount: input.mergeTempIds.filter((id) => id !== input.keepTempId)
        .length,
      quantity: result.quantity,
    })

    state.changeVersion++
    onUpdate(buildBomDraft(state))
    return { success: true, quantity: result.quantity }
  })

  return [consolidateParts]
}

function buildBomDraft(state: BomBuildState): BomDraft {
  const rootNode = state.rootTempId
    ? state.nodes.get(state.rootTempId)
    : undefined

  const defaultRoot: BomNodeDraft = {
    tempId: 'root-placeholder',
    name: 'Assembly (pending)',
    isNew: true,
    quantity: 1,
    children: [],
    requirementTempIds: [],
    rationale: '',
    confidence: 0,
  }

  // Build requirements coverage map
  const coverage: Record<string, Array<string>> = {}
  for (const node of state.nodes.values()) {
    for (const reqId of node.requirementTempIds) {
      if (!coverage[reqId]) coverage[reqId] = []
      coverage[reqId].push(node.tempId)
    }
  }

  return {
    rootAssembly: rootNode ?? defaultRoot,
    proposedParts: [...state.proposedParts],
    requirementsCoverage: coverage,
    uncoveredRequirements: [], // Will be populated during validation
    validationIssues: [],
  }
}
