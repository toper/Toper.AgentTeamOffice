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
