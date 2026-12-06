<template>
  <section class="page calculator">
    <header class="intro">
      <p class="eyebrow">Calculadora</p>
      <h1>Calcule sua meta</h1>
      <p class="muted">Descubra seu gasto calórico e defina a meta semanal. É a mesma conta do primeiro acesso.</p>
    </header>

    <TargetPlanner save-label="Salvar meta" allow-profile-only @saved="onSaved" />
  </section>
</template>

<script setup>
import { useRouter } from 'vue-router';
import { useToast } from 'vue-toastification';
import TargetPlanner from '../components/TargetPlanner.vue';

const router = useRouter();
const toast = useToast();

function onSaved() {
  toast.success('Meta atualizada!');
  router.push('/week');
}
</script>

<style scoped>
.calculator {
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.intro h1 {
  margin: 0.25rem 0;
  font-size: 1.5rem;
}

.intro p {
  margin: 0;
}
</style>
