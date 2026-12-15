import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'

/** Sizes in scene units; the picture has PIXELS_PER_UNIT, enough to stay sharp at the closest zoom. */
const PLATE_HEIGHT = 0.21
const FONT_SIZE = 0.135
const PADDING = 0.08
const CORNER = 0.04
const PIXELS_PER_UNIT = 768
/** A long name is set smaller, down to this share of FONT_SIZE, and then cut with "…". */
const MIN_FONT_SHARE = 0.6

export interface PlateText {
  text: string
  /** Font size and plate width in scene units. */
  fontSize: number
  width: number
}

/**
 * Fits a name on a plate at most `maxWidth` wide: the plate is as wide as the name needs; a name that
 * does not fit gets a smaller font and, when even that is too wide, is shortened.
 * `measure` gives a text's width in multiples of the font size.
 */
export function fitPlateText(name: string, maxWidth: number, measure: (text: string) => number): PlateText {
  const room = maxWidth - 2 * PADDING
  const fontSize = Math.max(FONT_SIZE * MIN_FONT_SHARE, Math.min(FONT_SIZE, room / Math.max(measure(name), 1e-6)))
  let text = name
  const letters = [...name]
  while (letters.length > 1 && measure(text) * fontSize > room + 1e-6) {
    letters.pop()
    text = `${letters.join('').trimEnd()}…`
  }
  return { text, fontSize, width: Math.min(maxWidth, measure(text) * fontSize + 2 * PADDING) }
}

/**
 * A flat sign with a person's name in their colour, to stick on the desk like the logo on the wall
 * (it faces +z). Owns its texture, material and geometry: free it with disposeNamePlate.
 */
export function createNamePlate(name: string, color: string, maxWidth: number, fontFamily: string): Mesh<PlaneGeometry, MeshBasicMaterial> {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')!
  const font = (px: number) => `600 ${px}px ${fontFamily}`
  context.font = font(100)
  const { text, fontSize, width } = fitPlateText(name, maxWidth, t => context.measureText(t).width / 100)

  canvas.width = Math.ceil(width * PIXELS_PER_UNIT)
  canvas.height = Math.ceil(PLATE_HEIGHT * PIXELS_PER_UNIT)
  context.fillStyle = color
  context.beginPath()
  context.roundRect(0, 0, canvas.width, canvas.height, CORNER * PIXELS_PER_UNIT)
  context.fill()
  context.fillStyle = '#ffffff'
  context.font = font(fontSize * PIXELS_PER_UNIT)
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(text, canvas.width / 2, canvas.height * 0.53)

  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  // Unlit, like the logo: the person's colour is the same as on their ring and in both themes.
  const material = new MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false })
  return new Mesh(new PlaneGeometry(width, PLATE_HEIGHT), material)
}

export function disposeNamePlate(plate: Mesh<PlaneGeometry, MeshBasicMaterial>): void {
  plate.removeFromParent()
  plate.material.map?.dispose()
  plate.material.dispose()
  plate.geometry.dispose()
}
