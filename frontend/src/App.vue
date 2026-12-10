<script setup lang="ts">
import { useRoute } from 'vue-router'
import TopBar from './components/TopBar.vue'
import { useAuthStore } from './stores/auth'

const route = useRoute()
const auth = useAuthStore()
</script>

<template>
  <TopBar v-if="auth.me && !route.meta.public" />
  <RouterView />
</template>

<style>
/* App shell: top bar, then the page filling the rest of the window (the office scene uses it). */
#app {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
}
body {
  margin: 0;
  font-family: system-ui, sans-serif;
  background: #f6f5f2;
  color: #2b2b2b;
}
.page {
  padding: 1rem 1.5rem;
  max-width: 72rem;
}
.page table {
  border-collapse: collapse;
  width: 100%;
}
.page th,
.page td {
  text-align: left;
  padding: 0.35rem 0.6rem;
  border-bottom: 1px solid #ddd8cc;
  vertical-align: top;
}
.field-error,
.error {
  color: #b3261e;
  font-size: 0.9rem;
}
.warning {
  color: #8a5a00;
}
.muted {
  color: #666;
}
.stack {
  display: grid;
  gap: 0.6rem;
  max-width: 28rem;
}
.stack label {
  display: grid;
  gap: 0.2rem;
}
</style>
