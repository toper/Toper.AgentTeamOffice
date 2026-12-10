import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'

/** HTML label pinned to a point of the scene. User text goes through textContent only, never innerHTML. */
export function createLabel(text: string, className: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = className
  element.textContent = text
  return new CSS2DObject(element)
}
