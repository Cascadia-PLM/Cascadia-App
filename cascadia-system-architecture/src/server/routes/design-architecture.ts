// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * The architecture of a design: its system elements as a tree, the interfaces
 * between them and the layout of the block diagram. Mounted under
 * `/api/v1/designs` through the `designs` mount point, so these keep the URLs
 * they had when the designs router declared them.
 */

import { Hono } from 'hono'
import { z } from 'zod'
import { interfaceKindSchema } from '@/items/types/interface'
import {
  systemPortDirectionSchema,
  systemPortSchema,
} from '@/items/types/system-element'
import { tagged } from '@/server/adapter'
import {
  requireBranchOfDesign,
  requireCommitOfDesign,
  requireTagOfDesign,
  rtmLinkSchema,
  rtmQuerySchema,
} from '@/server/routes/design-context'
import { SystemElementService } from '@/services/SystemElementService'
import { InterfaceService } from '@/services/InterfaceService'
import { VersionResolver } from '@/services/VersionResolver'
import {
  requireBranchAccess,
  requireDesignAccess,
  requireItemAccess,
  requireItemsAccess,
} from '@/auth/access'
import { apiHandler, created, parseQuery } from '@/api/handler'

const adapt = tagged('Designs')
const app = new Hono()

// GET /api/designs/:designId/architecture — the system architecture
// Recursive like the structure tree, and described the way that one is: the
// subtree is `unknown[]` on the wire rather than a `$ref`, which the snapshot
// would otherwise hoist every shared schema into.
/** Saved block positions of the diagram, by element or interface master id. */
const architectureLayoutSchema = z.record(
  z.string().uuid(),
  z.object({
    x: z.number().finite().min(-1_000_000).max(1_000_000),
    y: z.number().finite().min(-1_000_000).max(1_000_000),
  }),
)
const architectureLayoutBodySchema = z.object({
  positions: architectureLayoutSchema.refine(
    (positions) => Object.keys(positions).length <= 5000,
    'A layout holds at most 5000 blocks',
  ),
})

/**
 * One end of an interface as the block diagram names it: an element, and
 * either a port it has or one to create on it.
 */
const interfaceEndSchema = z.union([
  z.object({ elementId: z.string().uuid(), portId: z.string().uuid() }),
  z.object({
    elementId: z.string().uuid(),
    newPort: z.object({
      name: z.string().trim().min(1).max(60),
      direction: systemPortDirectionSchema,
    }),
  }),
])
const connectBodySchema = z.object({
  name: z.string().trim().max(200).nullish(),
  kind: interfaceKindSchema.nullish(),
  ends: z.array(interfaceEndSchema).min(1).max(50),
  branchId: z.string().uuid().optional(),
})
const attachBodySchema = z.object({
  end: interfaceEndSchema,
  branchId: z.string().uuid().optional(),
})

const architectureNodeSchema = z.object({
  itemId: z.string().uuid(),
  masterId: z.string().uuid(),
  itemNumber: z.string(),
  name: z.string().nullable(),
  revision: z.string(),
  state: z.string(),
  elementKind: z.string().nullable(),
  description: z.string().nullable(),
  relationshipId: z.string().uuid().optional(),
  ports: z.array(systemPortSchema),
  realizedBy: z.array(rtmLinkSchema),
  allocatedRequirements: z.array(rtmLinkSchema),
  /** The elements this one decomposes into — nodes of this same shape. */
  children: z.array(z.unknown()),
})
export const designArchitectureSchema = z.object({
  designId: z.string().uuid(),
  designCode: z.string(),
  designName: z.string(),
  context: z.object({
    type: z.enum(['released', 'branch', 'tag', 'commit']),
    id: z.string().uuid().nullable(),
  }),
  roots: z.array(architectureNodeSchema),
  interfaces: z.array(
    z.object({
      itemId: z.string().uuid(),
      masterId: z.string().uuid(),
      itemNumber: z.string(),
      name: z.string().nullable(),
      revision: z.string(),
      state: z.string(),
      kind: z.string().nullable(),
      ends: z.array(
        z.object({
          relationshipId: z.string().uuid(),
          elementItemId: z.string().uuid(),
          portId: z.string().uuid().nullable(),
          portMissing: z.boolean(),
        }),
      ),
    }),
  ),
  layout: architectureLayoutSchema,
  totals: z.object({
    elements: z.number().int(),
    realized: z.number().int(),
    allocated: z.number().int(),
    suspect: z.number().int(),
  }),
})

app.get(
  '/:designId/architecture',
  adapt(
    apiHandler<{ designId: string }>(
      {
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        openapi: {
          summary: 'System architecture of a design',
          description:
            "The DECOMPOSES tree of the design's system elements at a version context — main as it stands when no context is given, else the branch, tag or commit named — each element with its ports, the items that realize it and the requirements allocated to it; the design's interfaces with the ports they attach to; and the saved layout of the block diagram. Links are resolved and judged the way the requirements matrix resolves and judges them.",
          request: {
            params: z.object({ designId: z.string().uuid() }),
            query: rtmQuerySchema,
          },
          responses: {
            200: { schema: designArchitectureSchema },
          },
        },
      },
      async ({ params, request }) => {
        const { designId } = params
        const query = parseQuery(request, rtmQuerySchema)
        if (query.branch) await requireBranchOfDesign(designId, query.branch)
        if (query.tag) await requireTagOfDesign(designId, query.tag)
        if (query.commit) await requireCommitOfDesign(designId, query.commit)
        const context = VersionResolver.parseContext({
          designId,
          branch: query.branch,
          tag: query.tag,
          commit: query.commit,
        }) ?? { type: 'released', designId }
        return SystemElementService.forDesign(designId, context)
      },
    ),
  ),
)

// POST /api/designs/:designId/architecture/interfaces — draw a line
app.post(
  '/:designId/architecture/interfaces',
  adapt(
    apiHandler<{ designId: string }, z.infer<typeof connectBodySchema>>(
      {
        // An interface is an item of the architecture; drawing one creates it.
        permission: ['system_elements', 'create'],
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        body: connectBodySchema,
        openapi: {
          summary: 'Create an interface joining system elements',
          description:
            'Creates an Interface item in the design and attaches it to each end — the block diagram\'s "draw a line". An end names an element and either one of its ports or a port to create on it; each end names a different element, and an interface may have more than two (a bus). Creating a port is an edit of that element and needs it to be editable; attaching is an edit of the interface alone. Pass branchId to write inside an ECO.',
          request: { params: z.object({ designId: z.string().uuid() }) },
          responses: {
            201: {
              schema: z.object({
                interfaceId: z.string().uuid(),
                itemNumber: z.string(),
              }),
            },
          },
        },
      },
      async ({ params, body: { branchId, ...input }, user }) => {
        if (branchId) {
          await requireBranchOfDesign(params.designId, branchId)
          await requireBranchAccess(user.id, branchId)
        }
        // Before the service, whose refusals name the element
        await requireItemsAccess(
          user.id,
          input.ends.map((end) => end.elementId),
        )
        return created(
          await InterfaceService.connect(params.designId, input, user.id, {
            branchId,
          }),
        )
      },
    ),
  ),
)

// POST /api/designs/:designId/architecture/interfaces/:interfaceId/ends
app.post(
  '/:designId/architecture/interfaces/:interfaceId/ends',
  adapt(
    apiHandler<
      { designId: string; interfaceId: string },
      z.infer<typeof attachBodySchema>
    >(
      {
        permission: ['system_elements', 'update'],
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        body: attachBodySchema,
        openapi: {
          summary: 'Attach an interface to one more system element',
          description:
            'Adds an end to an existing interface — how a line becomes a bus. Refused when the interface already attaches to that element. Pass branchId to write inside an ECO, where the interface must be editable on that branch.',
          request: {
            params: z.object({
              designId: z.string().uuid(),
              interfaceId: z.string().uuid(),
            }),
          },
          responses: {
            201: { schema: z.object({ relationshipId: z.string().uuid() }) },
          },
        },
      },
      async ({ params, body: { end, branchId }, user }) => {
        await requireItemsAccess(user.id, [params.interfaceId, end.elementId])
        if (branchId) {
          await requireBranchOfDesign(params.designId, branchId)
          await requireBranchAccess(user.id, branchId)
        }
        return created(
          await InterfaceService.attach(params.interfaceId, end, user.id, {
            branchId,
          }),
        )
      },
    ),
  ),
)

// DELETE /api/designs/:designId/architecture/interface-ends/:relationshipId
app.delete(
  '/:designId/architecture/interface-ends/:relationshipId',
  adapt(
    apiHandler<{ designId: string; relationshipId: string }>(
      {
        permission: ['system_elements', 'update'],
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        openapi: {
          summary: 'Detach an interface from a system element',
          description:
            'Removes one end, named by the relationshipId the architecture read lists it under at the context being edited. The interface itself stays.',
          request: {
            params: z.object({
              designId: z.string().uuid(),
              relationshipId: z.string().uuid(),
            }),
          },
          responses: {
            200: { schema: z.object({ success: z.boolean() }) },
          },
        },
      },
      async ({ params, user }) => {
        const edge = await InterfaceService.requireEnd(params.relationshipId)
        await requireItemAccess(user.id, edge.sourceId)
        await InterfaceService.detach(params.relationshipId, user.id)
        return { success: true }
      },
    ),
  ),
)

// PUT /api/designs/:designId/architecture/layout — where the blocks sit
app.put(
  '/:designId/architecture/layout',
  adapt(
    apiHandler<
      { designId: string },
      z.infer<typeof architectureLayoutBodySchema>
    >(
      {
        permission: ['system_elements', 'update'],
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        body: architectureLayoutBodySchema,
        openapi: {
          summary:
            "Save the block positions of a design's architecture diagram",
          description:
            'Saves positions keyed by master id — of a system element, relative to the block it sits inside, or of an interface drawn as a bus node. Merged into what is stored: a block not named keeps its position. Presentation only: one layout per design, shared by every branch and tag, unversioned and outside change control — no checkout is needed to move a block.',
          request: { params: z.object({ designId: z.string().uuid() }) },
          responses: {
            200: { schema: z.object({ layout: architectureLayoutSchema }) },
          },
        },
      },
      async ({ params, body, user }) => ({
        layout: await SystemElementService.saveLayout(
          params.designId,
          body.positions,
          user.id,
        ),
      }),
    ),
  ),
)

// DELETE /api/designs/:designId/architecture/layout — arrange automatically
app.delete(
  '/:designId/architecture/layout',
  adapt(
    apiHandler<{ designId: string }>(
      {
        permission: ['system_elements', 'update'],
        access: ({ params, user }) =>
          requireDesignAccess(user.id, params.designId),
        openapi: {
          summary: "Reset the layout of a design's architecture diagram",
          description:
            'Forgets every saved block position, so the diagram arranges itself automatically again.',
          request: { params: z.object({ designId: z.string().uuid() }) },
          responses: {
            200: { schema: z.object({ success: z.boolean() }) },
          },
        },
      },
      async ({ params }) => {
        await SystemElementService.resetLayout(params.designId)
        return { success: true }
      },
    ),
  ),
)

export default app
