import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js'

/** HTML label pinned to a point of the scene. User text goes through textContent only, never innerHTML. */
export function createLabel(text: string, className: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = className
  element.textContent = text
  return new CSS2DObject(element)
}

/**
 * Name tag: a short text that is always shown, and details (one line each) that appear only while
 * the pointer is over the tag, so the scene stays readable with many people. textContent only.
 */
export function createTag(text: string, details: readonly string[], className: string): CSS2DObject {
  const element = document.createElement('div')
  element.className = `${className} tag`
  const name = document.createElement('span')
  name.className = 'tag-name'
  name.textContent = text
  element.append(name)
  const lines = details.filter(Boolean)
  if (lines.length) {
    element.classList.add('has-details')
    const box = document.createElement('div')
    box.className = 'tag-details'
    for (const text of lines) {
      const line = document.createElement('div')
      line.textContent = text
      box.append(line)
    }
    element.append(box)
  }
  return new CSS2DObject(element)
}
