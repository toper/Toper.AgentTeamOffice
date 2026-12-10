import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'

/** HTML label pinned to a point of the scene. User text goes through textContent only, never innerHTML. */
export function createLabel(text: string, className: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = className
  element.textContent = text
  return new CSS2DObject(element)
}

/**
 * Task plate: one or two lines and a tooltip with the full text (textContent only, never innerHTML).
 * With `anchorClass` the plate sits in a zero-size anchor at the point, so CSS can place it beside
 * the point (e.g. just below a desk's name plate) instead of centred on it.
 */
export function createPlate(line1: string, line2: string | null, tooltip: string, className: string, anchorClass?: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = className
  element.title = tooltip
  for (const [text, lineClass] of [
    [line1, 'line1'],
    [line2, 'line2'],
  ] as const) {
    if (!text) continue
    const line = document.createElement('div')
    line.className = lineClass
    line.textContent = text
    element.append(line)
  }
  if (!anchorClass) return new CSS2DObject(element)
  const anchor = document.createElement('div')
  anchor.className = anchorClass
  anchor.append(element)
  return new CSS2DObject(anchor)
}
