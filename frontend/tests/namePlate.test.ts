import { describe, expect, it } from 'vitest'
import { fitPlateText } from '../src/scene/namePlate'

/** Every letter half as wide as the font is tall. */
const measure = (text: string) => [...text].length * 0.5

describe('fitPlateText', () => {
  it('a_short_name_gets_a_plate_just_wide_enough', () => {
    const short = fitPlateText('Ewa', 1, measure)
    const longer = fitPlateText('Jarek K.', 1, measure)
    expect(short.text).toBe('Ewa')
    expect(short.fontSize).toBe(longer.fontSize)
    expect(short.width).toBeLessThan(longer.width)
  })

  it('a_long_name_is_set_smaller_and_kept_whole', () => {
    const plate = fitPlateText('Krzysztof Gonet', 1, measure)
    expect(plate.text).toBe('Krzysztof Gonet')
    expect(plate.fontSize).toBeLessThan(fitPlateText('Ewa', 1, measure).fontSize)
    expect(plate.width).toBeLessThanOrEqual(1)
  })

  it('a_name_too_long_even_for_the_smallest_font_is_shortened', () => {
    const plate = fitPlateText('Bardzo Długie Imię I Nazwisko Z Dopiskiem', 1, measure)
    expect(plate.text.endsWith('…')).toBe(true)
    expect(plate.text.startsWith('Bardzo')).toBe(true)
    expect(plate.width).toBeLessThanOrEqual(1)
  })
})
