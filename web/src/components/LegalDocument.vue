<template>
  <article class="legal">
    <RouterLink class="back" :to="backTo">← Voltar</RouterLink>
    <h1>{{ title }}</h1>
    <p class="meta">Versão de {{ LEGAL.updatedAt }}</p>
    <slot />
  </article>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { LEGAL } from '../legal';

defineProps({ title: { type: String, required: true } });

const auth = useAuthStore();
const backTo = computed(() => (auth.isAuthenticated ? '/today' : '/register'));
</script>

<style scoped>
.legal {
  max-width: 760px;
  margin: 0 auto;
  padding: 1rem 0 3rem;
  line-height: 1.65;
}

.back {
  display: inline-block;
  margin-bottom: 1rem;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

h1 {
  margin: 0 0 0.25rem;
}

.meta {
  margin: 0 0 1.5rem;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.legal :deep(h2) {
  margin: 2rem 0 0.5rem;
  font-size: 1.2rem;
}

.legal :deep(p),
.legal :deep(li) {
  font-size: 0.95rem;
}

.legal :deep(ul) {
  padding-left: 1.25rem;
}

.legal :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 0.75rem 0;
  font-size: 0.88rem;
}

.legal :deep(th),
.legal :deep(td) {
  padding: 0.5rem 0.6rem;
  border: 1px solid var(--color-border, rgba(127, 127, 127, 0.3));
  text-align: left;
  vertical-align: top;
}

.legal :deep(th) {
  background: rgba(127, 127, 127, 0.1);
}

.legal :deep(.callout) {
  margin: 1rem 0;
  padding: 0.75rem 1rem;
  border-left: 4px solid var(--color-primary);
  background: rgba(127, 127, 127, 0.08);
  border-radius: 6px;
}

@media (max-width: 600px) {
  .legal :deep(table) {
    display: block;
    overflow-x: auto;
  }
}
</style>
