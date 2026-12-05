<template>
  <Transition name="pill">
    <RouterLink v-if="visible" to="/assistant" class="assistant-pill" :class="{ ready: !assistant.running }" role="status">
      <Loader2 v-if="assistant.running" class="spin" :size="18" aria-hidden="true" />
      <Sparkles v-else :size="18" aria-hidden="true" />
      <span class="text">
        <strong>{{ title }}</strong>
        <small v-if="assistant.running">{{ assistant.step }}…</small>
        <small v-else>Toque para ver</small>
      </span>
    </RouterLink>
  </Transition>
</template>

<script setup>
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { Loader2, Sparkles } from '@lucide/vue';
import { useAssistantStore } from '../stores/assistant';

// Aviso flutuante e não bloqueante: mostra o andamento do assistente em qualquer tela.
const assistant = useAssistantStore();
const route = useRoute();

const visible = computed(() => route.path !== '/assistant' && (assistant.running || assistant.unread));
const lastMessage = computed(() => assistant.messages[assistant.messages.length - 1]);
const title = computed(() => {
  if (assistant.running) return 'Assistente trabalhando';
  if (lastMessage.value?.role === 'error') return 'O assistente teve um problema';
  return lastMessage.value?.draftStatus === 'pending' ? 'Rascunho pronto' : 'O assistente respondeu';
});
</script>

<style scoped>
.assistant-pill {
  position: fixed;
  left: 50%;
  bottom: calc(76px + env(safe-area-inset-bottom, 0px));
  z-index: 999;
  display: flex;
  align-items: center;
  gap: 0.625rem;
  width: max-content;
  max-width: min(92vw, 420px);
  padding: 0.625rem 1rem;
  transform: translateX(-50%);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-bg-card);
  color: var(--color-text-main);
  box-shadow: var(--shadow-lg);
  text-decoration: none;
}

.assistant-pill.ready {
  border-color: var(--color-primary);
}

.assistant-pill svg {
  flex-shrink: 0;
  color: var(--color-primary);
}

.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  line-height: 1.25;
}

.text strong {
  font-size: 0.9rem;
}

.text small {
  overflow: hidden;
  color: var(--color-text-muted);
  font-size: 0.78rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.pill-enter-active,
.pill-leave-active {
  transition: opacity 0.2s, transform 0.2s;
}

.pill-enter-from,
.pill-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
