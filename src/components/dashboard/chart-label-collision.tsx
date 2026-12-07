'use client'

import * as React from 'react'
import { formatChartDataLabel } from './chart-formatters'

export interface LabelBoxInput {
  id: string
  x: number
  y: number
  width: number
  height: number
  anchorX: number
  anchorY: number
  barHeight: number
  orientation: 'vertical' | 'horizontal'
}

export interface ChartLabelBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface LabelPlacementResult {
  id: string
  dx: number
  dy: number
  insideBar: boolean
}

interface PlacedRect {
  x: number
  y: number
  width: number
  height: number
}

function rectsOverlap(a: PlacedRect, b: PlacedRect, padX: number, padY: number): boolean {
  return (
    a.x < b.x + b.width + padX &&
    a.x + a.width + padX > b.x &&
    a.y < b.y + b.height + padY &&
    a.y + a.height + padY > b.y
  )
}

function overlapArea(a: PlacedRect, b: PlacedRect, padX: number, padY: number): number {
  const ox = Math.max(0, Math.min(a.x + a.width + padX, b.x + b.width) - Math.max(a.x, b.x))
  const oy = Math.max(0, Math.min(a.y + a.height + padY, b.y + b.height) - Math.max(a.y, b.y))
  return ox * oy
}

function withinBounds(rect: PlacedRect, bounds: ChartLabelBounds): boolean {
  return (
    rect.x >= bounds.minX &&
    rect.x + rect.width <= bounds.maxX &&
    rect.y >= bounds.minY &&
    rect.y + rect.height <= bounds.maxY
  )
}

/**
 * Pure collision-avoidance solver for rendered SVG data labels.
 * Only shifts labels whose bounding boxes collide or violate chart boundaries.
 */
export function resolveLabelBoxes(
  boxes: LabelBoxInput[],
  bounds: ChartLabelBounds
): Map<string, LabelPlacementResult> {
  const results = new Map<string, LabelPlacementResult>()
  if (boxes.length === 0) return results

  const padX = 4
  const padY = 3

  // Sort deterministically: vertical left-to-right; horizontal top-to-bottom
  const sorted = [...boxes].sort((a, b) => {
    if (a.orientation === 'horizontal' || b.orientation === 'horizontal') {
      if (Math.abs(a.anchorY - b.anchorY) > 1) return a.anchorY - b.anchorY
      return a.anchorX - b.anchorX
    }
    if (Math.abs(a.anchorX - b.anchorX) > 1) return a.anchorX - b.anchorX
    return b.anchorY - a.anchorY
  })

  const placed: PlacedRect[] = []

  for (const box of sorted) {
    const stepY = Math.max(13, Math.ceil(box.height) + 4)

    const candidates: { dx: number; dy: number; insideBar: boolean }[] =
      box.orientation === 'horizontal'
        ? [
            { dx: 0, dy: 0, insideBar: false },
            { dx: 0, dy: -4, insideBar: false },
            { dx: 0, dy: 4, insideBar: false },
            { dx: Math.max(16, Math.ceil(box.width) + 8), dy: 0, insideBar: false },
            { dx: Math.max(16, Math.ceil(box.width) + 8), dy: -4, insideBar: false },
            { dx: 0, dy: -stepY, insideBar: false },
            { dx: 0, dy: stepY, insideBar: false },
          ]
        : [
            { dx: 0, dy: 0, insideBar: false },
            { dx: 0, dy: -stepY, insideBar: false },
            { dx: 0, dy: -2 * stepY, insideBar: false },
            ...(box.barHeight >= box.height + 12
              ? [{ dx: 0, dy: Math.ceil(box.height) + 10, insideBar: true }]
              : []),
            ...(box.barHeight >= 2 * box.height + 18
              ? [{ dx: 0, dy: 2 * Math.ceil(box.height) + 14, insideBar: true }]
              : []),
            { dx: 10, dy: -stepY, insideBar: false },
            { dx: -10, dy: -stepY, insideBar: false },
            { dx: 12, dy: 0, insideBar: false },
            { dx: -12, dy: 0, insideBar: false },
            { dx: 0, dy: -3 * stepY, insideBar: false },
          ]

    let chosen: { dx: number; dy: number; insideBar: boolean; rect: PlacedRect } | null = null

    for (const cand of candidates) {
      // Clamp horizontal overflow gently only if needed so labels don't clip SVG edges
      let testX = box.x + cand.dx
      const testY = box.y + cand.dy

      if (testX < bounds.minX) testX = bounds.minX
      if (testX + box.width > bounds.maxX) testX = Math.max(bounds.minX, bounds.maxX - box.width)
      if (testY < bounds.minY) continue
      if (testY + box.height > bounds.maxY) continue

      const rect: PlacedRect = {
        x: testX,
        y: testY,
        width: box.width,
        height: box.height,
      }

      const hasCollision = placed.some((p) => rectsOverlap(rect, p, padX, padY))
      if (!hasCollision && withinBounds(rect, bounds)) {
        chosen = {
          dx: testX - box.x,
          dy: testY - box.y,
          insideBar: cand.insideBar,
          rect,
        }
        break
      }
    }

    // Fallback: pick candidate with minimum overlap area clamped safely inside chart bounds
    if (!chosen) {
      let bestScore = Number.POSITIVE_INFINITY
      for (const cand of candidates) {
        const clampedX = Math.min(
          Math.max(box.x + cand.dx, bounds.minX),
          Math.max(bounds.minX, bounds.maxX - box.width)
        )
        const clampedY = Math.min(
          Math.max(box.y + cand.dy, bounds.minY),
          Math.max(bounds.minY, bounds.maxY - box.height)
        )
        const rect: PlacedRect = {
          x: clampedX,
          y: clampedY,
          width: box.width,
          height: box.height,
        }
        const score = placed.reduce((acc, p) => acc + overlapArea(rect, p, padX, padY), 0)
        if (score < bestScore) {
          bestScore = score
          chosen = {
            dx: clampedX - box.x,
            dy: clampedY - box.y,
            insideBar: cand.insideBar,
            rect,
          }
        }
      }
    }

    if (chosen) {
      placed.push(chosen.rect)
      results.set(box.id, {
        id: box.id,
        dx: chosen.dx,
        dy: chosen.dy,
        insideBar: chosen.insideBar,
      })
    } else {
      results.set(box.id, { id: box.id, dx: 0, dy: 0, insideBar: false })
    }
  }

  return results
}

/**
 * Resolves collisions across all rendered `[data-chart-label="true"]` SVG text nodes
 * inside a chart container using their actual rendered `getBBox()` dimensions.
 */
export function resolveChartSvgLabels(container: HTMLElement): void {
  const svg = container.querySelector('svg.recharts-surface') as SVGSVGElement | null
  if (!svg) return

  const textNodes = Array.from(
    svg.querySelectorAll<SVGTextElement>('text[data-chart-label="true"]')
  )
  if (textNodes.length === 0) return

  // Compute safe SVG bounds so labels never clip or overlap the top legend
  const svgRect = svg.getBoundingClientRect()
  const svgWidth = svg.viewBox?.baseVal?.width || svg.clientWidth || svgRect.width || 600
  const svgHeight = svg.viewBox?.baseVal?.height || svg.clientHeight || svgRect.height || 280

  let minY = 10
  const legendEl = container.querySelector('.recharts-legend-wrapper') as HTMLElement | null
  if (legendEl && svgRect.height > 0) {
    const legendRect = legendEl.getBoundingClientRect()
    // Only constrain top if legend sits above the plot area
    if (legendRect.top <= svgRect.top + 45) {
      const legendBottomInSvg = legendRect.bottom - svgRect.top
      if (legendBottomInSvg > 0 && legendBottomInSvg < svgHeight * 0.35) {
        minY = Math.max(minY, legendBottomInSvg + 4)
      }
    }
  }

  const bounds: ChartLabelBounds = {
    minX: 4,
    maxX: Math.max(40, svgWidth - 4),
    minY,
    maxY: Math.max(minY + 20, svgHeight - 8),
  }

  // Step 1: Reset every label to its unshifted base position before measuring
  for (const el of textNodes) {
    const baseX = el.getAttribute('data-base-x')
    const baseY = el.getAttribute('data-base-y')
    const baseFill = el.getAttribute('data-base-fill') || '#1E293B'
    const haloColor = el.getAttribute('data-halo-color') || '#ffffff'
    if (baseX !== null) el.setAttribute('x', baseX)
    if (baseY !== null) el.setAttribute('y', baseY)
    el.setAttribute('fill', baseFill)
    el.setAttribute('stroke', haloColor)
    el.setAttribute('stroke-width', '2.5')

    const leader = el.parentElement?.querySelector<SVGLineElement>('line[data-chart-leader="true"]')
    if (leader) {
      leader.setAttribute('opacity', '0')
    }
  }

  // Step 2: Measure actual rendered SVG bounding boxes
  const inputs: LabelBoxInput[] = []
  const elById = new Map<string, SVGTextElement>()

  textNodes.forEach((el, idx) => {
    const id = el.getAttribute('data-label-id') || `lbl-${idx}`
    el.setAttribute('data-label-id', id)
    try {
      const bbox = el.getBBox()
      if (!bbox || bbox.width <= 0 || bbox.height <= 0) return

      const anchorX = parseFloat(el.getAttribute('data-anchor-x') || String(bbox.x + bbox.width / 2))
      const anchorY = parseFloat(el.getAttribute('data-anchor-y') || String(bbox.y + bbox.height))
      const barHeight = parseFloat(el.getAttribute('data-bar-height') || '0')
      const orientation =
        el.getAttribute('data-orientation') === 'horizontal' ? 'horizontal' : 'vertical'

      inputs.push({
        id,
        x: bbox.x,
        y: bbox.y,
        width: bbox.width,
        height: bbox.height,
        anchorX,
        anchorY,
        barHeight,
        orientation,
      })
      elById.set(id, el)
    } catch {
      // Ignore hidden/detached SVG nodes
    }
  })

  if (inputs.length === 0) return

  // Step 3: Resolve collisions
  const placements = resolveLabelBoxes(inputs, bounds)

  // Step 4: Apply adjustments and leader ticks only where shifted
  for (const input of inputs) {
    const el = elById.get(input.id)
    const placement = placements.get(input.id)
    if (!el || !placement) continue

    const baseX = parseFloat(el.getAttribute('data-base-x') || '0')
    const baseY = parseFloat(el.getAttribute('data-base-y') || '0')
    const newX = baseX + placement.dx
    const newY = baseY + placement.dy

    if (Math.abs(placement.dx) > 0.25 || Math.abs(placement.dy) > 0.25) {
      el.setAttribute('x', String(Math.round(newX * 10) / 10))
      el.setAttribute('y', String(Math.round(newY * 10) / 10))

      if (placement.insideBar) {
        el.setAttribute('fill', '#ffffff')
        el.setAttribute('stroke', 'rgba(15, 23, 42, 0.65)')
        el.setAttribute('stroke-width', '2.5')
      } else {
        const leader = el.parentElement?.querySelector<SVGLineElement>(
          'line[data-chart-leader="true"]'
        )
        if (leader) {
          if (input.orientation === 'vertical' && placement.dy < -6) {
            leader.setAttribute('x1', String(input.anchorX))
            leader.setAttribute('y1', String(input.anchorY - 1))
            leader.setAttribute('x2', String(newX))
            leader.setAttribute('y2', String(newY + 3))
            leader.setAttribute('opacity', '0.55')
          } else if (input.orientation === 'horizontal' && placement.dx > 8) {
            leader.setAttribute('x1', String(input.anchorX + 1))
            leader.setAttribute('y1', String(input.anchorY))
            leader.setAttribute('x2', String(newX - 2))
            leader.setAttribute('y2', String(newY))
            leader.setAttribute('opacity', '0.55')
          }
        }
      }
    }
  }
}

/**
 * React hook that dynamically resolves overlapping data labels whenever chart data
 * renders, animates, or resizes on desktop/mobile.
 */
export function useChartLabelCollision(
  containerRef: React.RefObject<HTMLDivElement | null>,
  deps: React.DependencyList
) {
  React.useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return

    let isResolving = false
    let rafId: number | null = null

    const runResolve = () => {
      if (isResolving) return
      isResolving = true
      try {
        resolveChartSvgLabels(container)
      } finally {
        isResolving = false
      }
    }

    const scheduleResolve = () => {
      if (isResolving) return
      if (rafId !== null) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        runResolve()
      })
    }

    // Run immediately and after Recharts animation frames settle
    scheduleResolve()
    const t1 = setTimeout(scheduleResolve, 180)
    const t2 = setTimeout(scheduleResolve, 520)
    const t3 = setTimeout(scheduleResolve, 1550)

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            scheduleResolve()
          })
        : null
    resizeObserver?.observe(container)

    const mutationObserver =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            if (!isResolving) {
              scheduleResolve()
            }
          })
        : null
    mutationObserver?.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['x', 'y', 'width', 'height', 'd'],
    })

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId)
      clearTimeout(t1)
      clearTimeout(t2)
      clearTimeout(t3)
      resizeObserver?.disconnect()
      mutationObserver?.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

export interface CollidingDataLabelProps {
  x?: number | string
  y?: number | string
  width?: number | string
  height?: number | string
  value?: unknown
  index?: number
  orientation?: 'vertical' | 'horizontal'
  fill?: string
  haloColor?: string
  fontSize?: number
  offset?: number
  leaderColor?: string
}

/**
 * Custom SVG Label renderer for Recharts `<LabelList content={...} />`.
 * Renders the formatted full numeric value along with metadata attributes used by
 * `useChartLabelCollision` for bounding-box collision avoidance.
 */
export function CollidingDataLabel({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  value,
  index = 0,
  orientation = 'vertical',
  fill = '#1E293B',
  haloColor = '#ffffff',
  fontSize = 9.5,
  offset = 6,
  leaderColor = '#64748B',
}: CollidingDataLabelProps) {
  const formatted = formatChartDataLabel(value)
  if (!formatted) return null

  const nx = Number(x) || 0
  const ny = Number(y) || 0
  const nw = Number(width) || 0
  const nh = Number(height) || 0

  const isHorizontal = orientation === 'horizontal'

  const anchorX = isHorizontal ? nx + Math.max(0, nw) : nx + nw / 2
  const anchorY = isHorizontal ? ny + nh / 2 : nh < 0 ? ny + nh : ny

  const baseX = isHorizontal ? anchorX + offset : anchorX
  const baseY = isHorizontal ? anchorY : anchorY - offset

  return (
    <g className="recharts-label">
      <line
        data-chart-leader="true"
        x1={anchorX}
        y1={anchorY}
        x2={baseX}
        y2={baseY}
        stroke={leaderColor}
        strokeWidth={1}
        strokeDasharray="2 2"
        opacity={0}
        pointerEvents="none"
      />
      <text
        data-chart-label="true"
        data-label-index={index}
        data-base-x={baseX}
        data-base-y={baseY}
        data-anchor-x={anchorX}
        data-anchor-y={anchorY}
        data-bar-height={Math.abs(nh)}
        data-orientation={orientation}
        data-base-fill={fill}
        data-halo-color={haloColor}
        x={baseX}
        y={baseY}
        fill={fill}
        stroke={haloColor}
        strokeWidth={2.5}
        paintOrder="stroke"
        fontSize={fontSize}
        fontWeight={700}
        textAnchor={isHorizontal ? 'start' : 'middle'}
        dominantBaseline={isHorizontal ? 'central' : 'auto'}
        pointerEvents="none"
      >
        {formatted}
      </text>
    </g>
  )
}
