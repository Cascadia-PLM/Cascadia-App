// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import type { ChangeOrder } from '@cascadia/commons/items/types/change-order'
import {
  Card,
  CardContent,
  PropertiesPanel,
  Property,
  PropertyList,
} from '@/components/ui'

function titleCase(value: string | undefined): string | undefined {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : undefined
}

function formatDate(value: Date | string | undefined): string | undefined {
  return value ? new Date(value).toLocaleDateString() : undefined
}

/**
 * The change order's short, standing facts, read at a glance beside the page
 * content. Shown while reading; the edit form replaces it while editing. The
 * number and the state are not repeated here: they are in the page header.
 */
export function ChangeOrderPropertiesPanel({
  changeOrder,
}: {
  changeOrder: ChangeOrder
}) {
  return (
    <PropertiesPanel>
      <PropertyList>
        <Property label="Name">{changeOrder.name}</Property>
        <Property label="Change type">{changeOrder.changeType}</Property>
        <Property label="Priority">{titleCase(changeOrder.priority)}</Property>
        <Property label="Risk level">
          {titleCase(changeOrder.riskLevel)}
        </Property>
        <Property label="Created">{formatDate(changeOrder.createdAt)}</Property>
        <Property label="Last modified">
          {formatDate(changeOrder.modifiedAt)}
        </Property>
        <Property label="Submission date">
          {formatDate(changeOrder.submittedAt)}
        </Property>
        <Property label="Approval date">
          {formatDate(changeOrder.approvedAt)}
        </Property>
      </PropertyList>
    </PropertiesPanel>
  )
}

/**
 * The three long texts of a change order, as prose. A text that was not
 * written is left out; with none written the card says so in one line.
 */
export function ChangeOrderNarrative({
  changeOrder,
}: {
  changeOrder: ChangeOrder
}) {
  const sections = [
    { heading: 'Description', text: changeOrder.description },
    { heading: 'Reason for change', text: changeOrder.reasonForChange },
    { heading: 'Impact', text: changeOrder.impactDescription },
  ].filter((section) => Boolean(section.text))

  return (
    <Card>
      <CardContent className="space-y-4 pt-4">
        {sections.length === 0 ? (
          <p className="text-sm text-fg-muted">
            No description, reason or impact has been written yet.
          </p>
        ) : (
          sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-sm font-semibold text-fg">
                {section.heading}
              </h2>
              <p className="mt-1 whitespace-pre-wrap text-sm text-fg">
                {section.text}
              </p>
            </section>
          ))
        )}
      </CardContent>
    </Card>
  )
}
