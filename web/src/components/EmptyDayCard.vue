<template>
  <div class="empty card">
    <h3>Registre seu primeiro alimento</h3>
    <p class="muted">Leva segundos. Escolha o jeito mais fácil:</p>
    <ul class="ways">
      <li><Search :size="18" aria-hidden="true" /> <span><b>Buscar</b> entre milhares de alimentos brasileiros</span></li>
      <li><ScanBarcode :size="18" aria-hidden="true" /> <span><b>Escanear</b> o código de barras da embalagem</span></li>
      <li><Camera :size="18" aria-hidden="true" /> <span><b>Fotografar</b> a tabela nutricional do rótulo</span></li>
      <li><Utensils :size="18" aria-hidden="true" /> <span>Contar em <b>colheres, fatias e unidades</b>, sem balança</span></li>
    </ul>
    <button type="button" class="primary-btn" @click="$emit('add')">Adicionar alimento</button>
  </div>
</template>

<script setup>
import { Camera, ScanBarcode, Search, Utensils } from '@lucide/vue';

defineEmits(['add']);
</script>

<style scoped>
.empty {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.empty h3 {
  margin: 0;
  font-size: 1.1rem;
}

.muted {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.ways {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  font-size: 0.9rem;
}

.ways li {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
}

.ways svg {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--color-primary);
}

.primary-btn {
  min-height: 48px;
  border: none;
  border-radius: var(--radius-full, 999px);
  background: var(--color-primary);
  color: #fff;
  font: inherit;
  font-weight: 700;
  cursor: pointer;
}
</style>
