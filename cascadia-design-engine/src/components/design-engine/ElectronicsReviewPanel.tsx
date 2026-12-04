// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * ElectronicsReviewPanel — what was designed for each circuit board.
 *
 * Shows the things a reviewer checks first: did the electrical rules check
 * pass, how far the draft routing got, what the supply rails carry against
 * what their sources can deliver, and which MCU pin does what. The layout is
 * labelled a draft wherever it appears: placement and autorouting are a
 * starting point for a person, not a board to send to fabrication.
 */

import { AlertCircle, Check, CircuitBoard, RefreshCw } from 'lucide-react'
import { isLoosePassive } from '../../design-engine/electronics/wiring'
import type {
  BoardDesign,
  ElectronicsArtifacts,
} from '@/design-engine/multidomain-types'
import { Button } from '@/components/ui/Button'
import { Badge } from '@/components/ui/Badge'
import { cn } from '@/utils'

interface ElectronicsReviewPanelProps {
  electronics: ElectronicsArtifacts | undefined
  isStreaming: boolean
  onRevise?: (boardTempId: string, feedback: string) => void
  onConfirm: () => void
  /** Link to a staged file (schematic plot, board render) when one can be served. */
  fileHref?: (fileId: string) => string | undefined
  className?: string
}

function railLoad(board: BoardDesign) {
  return board.rails.map((rail) => {
    const typical = rail.loads.reduce((s, l) => s + l.typicalMa, 0)
    const peak = rail.loads.reduce((s, l) => s + l.peakMa, 0)
    return { ...rail, typical, peak, over: peak > rail.maxCurrentMa }
  })
}

export function ElectronicsReviewPanel({
  electronics,
  isStreaming,
  onRevise,
  onConfirm,
  fileHref,
  className,
}: ElectronicsReviewPanelProps) {
  const boards = electronics?.boards ?? []
  const ready = boards.filter((b) => b.status === 'board_ok')
  const wirings = electronics?.wirings ?? []
  const wired = wirings.filter((w) => w.status === 'wired')

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
          Electronics Review
        </h3>
        <Badge variant="outline" className="text-xs">
          {[
            boards.length > 0 || wirings.length === 0
              ? `${ready.length}/${boards.length} boards designed`
              : '',
            wirings.length > 0
              ? `${wired.length}/${wirings.length} controllers wired`
              : '',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Badge>
      </div>

      {boards.length === 0 && wirings.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {isStreaming
            ? 'Designing the circuit boards…'
            : 'This design has no circuit boards.'}
        </p>
      )}

      {boards.map((board) => {
        const ercErrors = board.erc?.errors.length ?? 0
        const drcErrors = board.drc?.errors.length ?? 0
        const plot = board.files?.schematicPlot
        const render = board.files?.render
        return (
          <div
            key={board.boardTempId}
            className="border border-slate-200 dark:border-slate-700 rounded-lg"
          >
            <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800">
              {board.status === 'board_ok' ? (
                <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
              ) : board.status === 'failed' ? (
                <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
              ) : (
                <CircuitBoard className="h-4 w-4 text-slate-400 flex-shrink-0" />
              )}
              <span className="flex-1 truncate text-sm font-medium text-slate-700 dark:text-slate-300">
                {board.name}
              </span>
              <span className="text-[11px] text-slate-400 whitespace-nowrap">
                {board.circuit.components.length} parts ·{' '}
                {board.circuit.nets.length} nets · {board.board.widthMm} ×{' '}
                {board.board.heightMm} mm
              </span>
            </div>

            <div className="px-3 py-2 space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="flex flex-wrap gap-1.5">
                <Badge
                  variant="outline"
                  className={cn(
                    'text-[10px] px-1.5 py-0',
                    ercErrors === 0
                      ? 'text-green-700 dark:text-green-400 border-green-300 dark:border-green-800'
                      : 'text-red-600 dark:text-red-400 border-red-300 dark:border-red-800',
                  )}
                >
                  ERC{' '}
                  {ercErrors === 0
                    ? 'clean'
                    : `${ercErrors} error${ercErrors === 1 ? '' : 's'}`}
                </Badge>
                {board.routing && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                    Draft layout:{' '}
                    {board.routing.attempted
                      ? `${board.routing.routedNets}/${board.routing.totalNets} nets routed`
                      : 'placed, not routed'}
                  </Badge>
                )}
                {board.drc && (
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                    DRC {drcErrors} error{drcErrors === 1 ? '' : 's'} ·{' '}
                    {board.drc.unconnectedCount} unconnected
                  </Badge>
                )}
                {plot && fileHref?.(plot) && (
                  <a
                    className="underline text-cyan-600 dark:text-cyan-400"
                    href={fileHref(plot)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Schematic
                  </a>
                )}
                {render && fileHref?.(render) && (
                  <a
                    className="underline text-cyan-600 dark:text-cyan-400"
                    href={fileHref(render)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Board view
                  </a>
                )}
              </div>

              {board.routing && (
                <p className="text-amber-600 dark:text-amber-400">
                  The layout is a draft: placement and autorouting are a
                  starting point for review in KiCad, not a fabrication-ready
                  board.
                </p>
              )}

              {board.issues && board.issues.length > 0 && (
                <ul className="list-disc pl-4 text-red-600 dark:text-red-400 space-y-0.5">
                  {board.issues.slice(0, 8).map((issue, index) => (
                    <li key={index}>{issue}</li>
                  ))}
                </ul>
              )}

              {board.rails.length > 0 && (
                <div>
                  <p className="font-medium text-slate-700 dark:text-slate-300">
                    Supply rails
                  </p>
                  <ul className="space-y-0.5">
                    {railLoad(board).map((rail) => (
                      <li
                        key={rail.net}
                        className={cn(
                          rail.over && 'text-red-600 dark:text-red-400',
                        )}
                      >
                        {rail.net} ({rail.voltage} V from {rail.sourceRef}):{' '}
                        {Math.round(rail.typical)} mA typical,{' '}
                        {Math.round(rail.peak)} mA peak of {rail.maxCurrentMa}{' '}
                        mA
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {board.pinMap.length > 0 && (
                <details>
                  <summary className="cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                    Pin map ({board.pinMap.length} signals)
                  </summary>
                  <table className="mt-1 w-full text-left">
                    <tbody>
                      {board.pinMap.map((pin) => (
                        <tr key={pin.signal}>
                          <td className="pr-2 font-mono">{pin.signal}</td>
                          <td className="pr-2">{pin.frameworkPin}</td>
                          <td className="pr-2">
                            {pin.function.replace('_', ' ')}
                            {pin.activeLow ? ' (active low)' : ''}
                          </td>
                          <td className="text-slate-400">{pin.net}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>
              )}

              <details>
                <summary className="cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                  Components ({board.circuit.components.length})
                </summary>
                <ul className="mt-1 columns-2 gap-4">
                  {board.circuit.components.map((component) => (
                    <li key={component.ref} className="truncate">
                      <span className="font-mono">{component.ref}</span>{' '}
                      {component.value}
                    </li>
                  ))}
                </ul>
              </details>

              {onRevise && (
                <Button
                  size="sm"
                  variant="outline"
                  className="gap-1"
                  disabled={isStreaming}
                  onClick={() => {
                    const feedback = window.prompt(
                      `What should change on "${board.name}"?`,
                    )
                    if (feedback?.trim())
                      onRevise(board.boardTempId, feedback.trim())
                  }}
                >
                  <RefreshCw className="h-3 w-3" />
                  Revise
                </Button>
              )}
            </div>
          </div>
        )
      })}

      {wirings.map((wiring) => (
        <div
          key={wiring.controllerTempId}
          className="border border-slate-200 dark:border-slate-700 rounded-lg"
        >
          <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800">
            {wiring.status === 'wired' ? (
              <Check className="h-4 w-4 text-green-500 flex-shrink-0" />
            ) : wiring.status === 'failed' ? (
              <AlertCircle className="h-4 w-4 text-red-500 flex-shrink-0" />
            ) : (
              <CircuitBoard className="h-4 w-4 text-slate-400 flex-shrink-0" />
            )}
            <span className="flex-1 truncate text-sm font-medium text-slate-700 dark:text-slate-300">
              {wiring.name}
            </span>
            <span className="text-[11px] text-slate-400 whitespace-nowrap">
              wired · {wiring.modules.length} parts · {wiring.nets.length} nets
            </span>
          </div>

          <div className="px-3 py-2 space-y-2 text-xs text-slate-600 dark:text-slate-400">
            <p>
              A bought controller board wired to bought parts: no circuit board
              is designed. The wiring is checked against the pinouts in the
              component catalog.
            </p>

            {(wiring.unverified?.length ?? 0) > 0 && (
              <p className="text-amber-600 dark:text-amber-400">
                Pinout assumed, not from the catalog:{' '}
                {wiring.unverified?.join(', ')}. Check these terminals against
                the parts before building.
              </p>
            )}

            {(wiring.issues?.length ?? 0) > 0 && (
              <ul className="list-disc pl-4 text-red-600 dark:text-red-400">
                {wiring.issues?.slice(0, 12).map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}

            {wiring.pinMap.length > 0 && (
              <details open>
                <summary className="cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                  Pin map ({wiring.pinMap.length} signals)
                </summary>
                <table className="mt-1 w-full text-left">
                  <tbody>
                    {wiring.pinMap.map((pin) => (
                      <tr key={pin.signal}>
                        <td className="pr-2 font-mono">{pin.signal}</td>
                        <td className="pr-2">{pin.mcuPin}</td>
                        <td className="pr-2">
                          {pin.function.replace('_', ' ')}
                          {pin.activeLow ? ' (active low)' : ''}
                        </td>
                        <td className="text-slate-400">{pin.net}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </details>
            )}

            <details>
              <summary className="cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                Wiring list ({wiring.nets.length} nets)
              </summary>
              <table className="mt-1 w-full text-left">
                <tbody>
                  {wiring.nets.map((net) => (
                    <tr key={net.name} className="align-top">
                      <td className="pr-2 font-mono whitespace-nowrap">
                        {net.name}
                      </td>
                      <td className="pr-2">
                        {net.connections
                          .map((c) => `${c.ref} ${c.pin}`)
                          .join(' — ')}
                      </td>
                      <td className="text-slate-400 whitespace-nowrap">
                        {net.wireAwg ? `${net.wireAwg} AWG` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>

            {[
              {
                title: 'Wired parts',
                parts: wiring.modules.filter((m) => !isLoosePassive(m)),
              },
              {
                title: 'Resistors, capacitors and diodes',
                parts: wiring.modules.filter(isLoosePassive),
              },
            ]
              .filter((group) => group.parts.length > 0)
              .map((group) => (
                <details key={group.title}>
                  <summary className="cursor-pointer select-none font-medium text-slate-700 dark:text-slate-300">
                    {group.title} ({group.parts.length})
                  </summary>
                  <ul className="mt-1">
                    {group.parts.map((part) => (
                      <li key={part.ref} className="truncate">
                        <span className="font-mono">{part.ref}</span>{' '}
                        {part.name}
                        {part.role ? (
                          <span className="text-slate-400"> — {part.role}</span>
                        ) : null}
                        {part.pinoutSource === 'assumed' ? ' (assumed)' : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              ))}

            {onRevise && (
              <Button
                size="sm"
                variant="outline"
                className="gap-1"
                disabled={isStreaming}
                onClick={() => {
                  const feedback = window.prompt(
                    `What should change in the wiring of "${wiring.name}"?`,
                  )
                  if (feedback?.trim())
                    onRevise(wiring.controllerTempId, feedback.trim())
                }}
              >
                <RefreshCw className="h-3 w-3" />
                Revise
              </Button>
            )}
          </div>
        </div>
      ))}

      <Button
        variant="default"
        className="w-full"
        disabled={
          isStreaming ||
          (boards.length + wirings.length > 0 &&
            ready.length + wired.length === 0)
        }
        onClick={onConfirm}
      >
        <Check className="h-4 w-4 mr-2" />
        Confirm electronics &amp; proceed to CAD
      </Button>
    </div>
  )
}
