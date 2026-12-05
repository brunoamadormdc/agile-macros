<template>
  <div class="page centered-page">
    <div class="card result-card">
      <div class="icon"><TriangleAlert :size="44" aria-hidden="true" /></div>
      <h1>Recursos pagos indisponíveis</h1>
      <p>Esta versão inicial funciona inteiramente no plano gratuito.</p>
      <p class="description">
        Continue registrando suas refeições e acompanhando suas metas semanais.
      </p>
      <div class="actions">
        <button class="btn btn-primary" @click="goToDiary">
          Ir para o diário
        </button>
        <button class="btn ghost" @click="goHome">
          Voltar ao Início
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { TriangleAlert } from '@lucide/vue';
import { useRouter } from 'vue-router';

const router = useRouter();

function goToDiary() {
  router.push('/today');
}

function goHome() {
  router.push('/');
}
</script>

<style scoped>
.centered-page {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 80vh;
}

.result-card {
  text-align: center;
  max-width: 400px;
  padding: 3rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.5rem;
}

.icon {
  display: flex;
  justify-content: center;
  margin-bottom: 0.5rem;
  color: var(--color-warning, #f59e0b);
}

.description {
  color: var(--color-text-muted);
  font-size: 1.1rem;
}

.actions {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    width: 100%;
}

.btn-primary {
  background: var(--color-primary);
  color: white;
}
</style>
