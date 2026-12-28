// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

import { useTranslation } from 'react-i18next'
import { changeOrderPropertiesPanel_i18n_namespace } from './ChangeOrderPropertiesPanel.i18n'
import type { ChangeOrder } from '@cascadia/commons/items/types/change-order'
import { common_i18n_namespace } from '@/i18n/common.i18n'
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
  const { t } = useTranslation(changeOrderPropertiesPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  return (
    <PropertiesPanel>
      <PropertyList>
        <Property label={tc('name')}>{changeOrder.name}</Property>
        <Property label={tc('changeType')}>{changeOrder.changeType}</Property>
        <Property label={tc('priority')}>
          {titleCase(changeOrder.priority)}
        </Property>
        <Property label={tc('riskLevel')}>
          {titleCase(changeOrder.riskLevel)}
        </Property>
        <Property label={tc('created')}>
          {formatDate(changeOrder.createdAt)}
        </Property>
        <Property label={tc('lastModified')}>
          {formatDate(changeOrder.modifiedAt)}
        </Property>
        <Property label={t('submissionDate')}>
          {formatDate(changeOrder.submittedAt)}
        </Property>
        <Property label={t('approvalDate')}>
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
  const { t } = useTranslation(changeOrderPropertiesPanel_i18n_namespace)
  const { t: tc } = useTranslation(common_i18n_namespace)
  const sections = [
    { heading: tc('description'), text: changeOrder.description },
    { heading: tc('reasonForChange'), text: changeOrder.reasonForChange },
    { heading: t('impact'), text: changeOrder.impactDescription },
  ].filter((section) => Boolean(section.text))

  return (
    <Card>
      <CardContent className="space-y-4 pt-4">
        {sections.length === 0 ? (
          <p className="text-sm text-fg-muted">{t('noNarrative')}</p>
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
