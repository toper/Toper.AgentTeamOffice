<script setup lang="ts">
import { onMounted, reactive } from 'vue'
import { CHARACTER_LABELS, CHARACTERS, isCharacterName, type CharacterName } from '../scene/assets'

/**
 * Grid of the office characters with their pictures. `modelValue` is the chosen id (null = default,
 * which is `defaultId`, picked from the user id). Emits `choose` with the new id, or null for the default.
 */
const props = defineProps<{ modelValue: string | null; defaultId: CharacterName; disabled?: boolean }>()
const emit = defineEmits<{ choose: [id: string | null] }>()

const pictures = reactive<Partial<Record<CharacterName, string>>>({})

onMounted(async () => {
  try {
    // Loaded lazily: three.js stays out of the profile bundle until the picker shows.
    const { portrait } = await import('../scene/portraits')
    for (const name of CHARACTERS) {
      portrait(name).then(
        url => (pictures[name] = url),
        () => {}, // No picture (no WebGL): the name alone is shown.
      )
    }
  } catch {
    // Pictures are optional.
  }
})

// An id this client does not know shows the default model in the scene, so the default is marked here too.
const isChosen = (name: CharacterName) => (isCharacterName(props.modelValue) ? props.modelValue : props.defaultId) === name
</script>

<template>
  <div class="picker" role="radiogroup" aria-label="Postać w biurze">
    <button
      v-for="name in CHARACTERS"
      :key="name"
      type="button"
      role="radio"
      class="option"
      :class="{ chosen: isChosen(name) }"
      :aria-checked="isChosen(name)"
      :disabled="disabled"
      @click="emit('choose', name)"
    >
      <img v-if="pictures[name]" :src="pictures[name]" alt="" width="80" height="100" />
      <span v-else class="placeholder" aria-hidden="true"></span>
      <span class="label">{{ CHARACTER_LABELS[name] }}</span>
      <span v-if="name === defaultId" class="hint">domyślna</span>
    </button>
  </div>
  <button
    v-if="modelValue !== null"
    type="button"
    class="link"
    :disabled="disabled"
    @click="emit('choose', null)"
  >
    Wróć do domyślnej postaci
  </button>
</template>

<style scoped>
.picker {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
  gap: 0.6rem;
  max-width: 44rem;
}
.option {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2rem;
  padding: 0.5rem 0.3rem;
  border: 2px solid var(--line);
  border-radius: var(--radius-small);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.option:hover:not(:disabled) {
  background: var(--hover);
}
.option.chosen {
  border-color: var(--accent);
  background: var(--badge-bg);
}
.option:disabled {
  cursor: default;
  opacity: 0.6;
}
.option:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
img,
.placeholder {
  width: 80px;
  height: 100px;
}
.placeholder {
  border-radius: 6px;
  background: var(--surface-2);
}
.label {
  font-size: 0.82rem;
  font-weight: 600;
}
.hint {
  font-size: 0.7rem;
  color: var(--text-3);
}
.link {
  margin-top: 0.6rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--link);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
}
</style>
