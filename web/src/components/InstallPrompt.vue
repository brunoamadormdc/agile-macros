<template>
  <aside v-if="visible" class="install-prompt" role="complementary" aria-label="Instalar o aplicativo">
    <Smartphone class="install-icon" :size="22" aria-hidden="true" />
    <div class="install-text">
      <strong>Instale o MacroWeek</strong>
      <span v-if="canInstall">Abre em tela cheia, direto da tela inicial.</span>
      <span v-else>
        Toque em <Share :size="14" class="inline-icon" aria-hidden="true" /> <b>Compartilhar</b> e depois em
        <b>Adicionar à Tela de Início</b>.
      </span>
    </div>
    <button v-if="canInstall" type="button" class="install-btn" @click="install">Instalar</button>
    <button type="button" class="install-close" aria-label="Agora não" @click="snooze">
      <X :size="18" aria-hidden="true" />
    </button>
  </aside>
</template>

<script setup>
import { Share, Smartphone, X } from '@lucide/vue';
import { useInstallPrompt } from '../composables/useInstallPrompt';

const { visible, canInstall, install, snooze } = useInstallPrompt();
</script>

<style scoped>
.install-prompt {
  position: fixed;
  left: 12px;
  right: 12px;
  bottom: calc(72px + env(safe-area-inset-bottom, 0px));
  z-index: 40;
  max-width: 520px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 0.75rem 0.75rem 1rem;
  background: var(--color-bg-card);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg, 16px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
}

.install-icon {
  flex-shrink: 0;
  color: var(--color-primary);
}

.install-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  font-size: 0.8rem;
  color: var(--color-text-muted);
  line-height: 1.35;
}

.install-text strong {
  color: var(--color-text-main);
  font-size: 0.9rem;
}

.inline-icon {
  display: inline-block;
  vertical-align: -2px;
}

.install-btn {
  flex-shrink: 0;
  min-height: 40px;
  padding: 0 1rem;
  border: none;
  border-radius: var(--radius-full, 999px);
  background: var(--color-primary);
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}

.install-close {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}
</style>
