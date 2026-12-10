import { Color, MeshStandardMaterial, type Material } from 'three'
import type { CharacterName } from './assets'

/**
 * Kenney Mini Characters share one colour-map texture: a 16 × 4 grid of colour swatches. The shirt
 * of each model uses one swatch (found by recolouring every swatch in turn and looking): column, row.
 */
const SHIRT_SWATCH: Record<CharacterName, [number, number]> = {
  'female-a': [5, 1],
  'female-b': [1, 3],
  'female-c': [1, 1],
  'female-d': [3, 3],
  'male-a': [9, 2],
  'male-b': [15, 2],
  'male-c': [1, 1],
  'male-d': [7, 3],
}
/** The same swatch can colour trousers or hair too: only vertices moved by these bones are the shirt. */
const SHIRT_BONES = ['torso', 'arm-left', 'arm-right']
/** Swatches are vertical gradients; the tint keeps a similar shading from top to bottom. */
const SHADE = 0.3

/**
 * Per-character shirt colours. The template material is cloned per model and colour (never
 * modified) and the clone recolours the shirt swatch in the shader. Clones are shared by all
 * characters with the same model and colour and live until dispose().
 */
export class ShirtTints {
  private readonly cache = new Map<string, Material>()

  /** `boneNames`: the skeleton's bones in skinIndex order. */
  material(template: Material, model: CharacterName, boneNames: readonly string[], color: string): Material {
    const key = `${template.uuid}|${model}|${color}`
    // Only clones are cached (and disposed); other materials are the shared template's, used as they are.
    if (!(template instanceof MeshStandardMaterial)) return template
    let material = this.cache.get(key)
    if (!material) this.cache.set(key, (material = tinted(template, model, boneNames, color)))
    return material
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose()
    this.cache.clear()
  }
}

function tinted(template: MeshStandardMaterial, model: CharacterName, boneNames: readonly string[], color: string) {
  const material = template.clone()
  const [column, row] = SHIRT_SWATCH[model]
  const bones = SHIRT_BONES.map(b => boneNames.indexOf(b))
  material.onBeforeCompile = shader => {
    shader.uniforms.shirtColor = { value: new Color(color) }
    shader.uniforms.shirtSwatch = { value: [column, row] }
    shader.uniforms.shirtBones = { value: bones }
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec2 shirtSwatch;
uniform vec3 shirtBones;
varying float vShirt;
varying float vShirtShade;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
{
  float shirtBone = -1.0;
#ifdef USE_SKINNING
  float w = skinWeight.x;
  shirtBone = skinIndex.x;
  if (skinWeight.y > w) { w = skinWeight.y; shirtBone = skinIndex.y; }
  if (skinWeight.z > w) { w = skinWeight.z; shirtBone = skinIndex.z; }
  if (skinWeight.w > w) { w = skinWeight.w; shirtBone = skinIndex.w; }
#endif
  bool onShirtBone = abs(shirtBone - shirtBones.x) < 0.5 || abs(shirtBone - shirtBones.y) < 0.5 || abs(shirtBone - shirtBones.z) < 0.5;
  vec2 swatch = floor(uv * vec2(16.0, 4.0));
  vShirt = onShirtBone && all(equal(swatch, shirtSwatch)) ? 1.0 : 0.0;
  vShirtShade = fract(uv.y * 4.0);
}`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 shirtColor;
varying float vShirt;
varying float vShirtShade;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
if (vShirt > 0.5) diffuseColor.rgb = shirtColor * (1.0 - ${SHADE.toFixed(2)} * vShirtShade);`,
      )
  }
  // Same shader code for every colour: one compiled program, colours are uniforms.
  material.customProgramCacheKey = () => 'shirt-tint'
  return material
}
