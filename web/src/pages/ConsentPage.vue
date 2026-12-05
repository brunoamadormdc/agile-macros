<template>
  <section class="page consent-page">
    <div class="card">
      <h2>Atualizamos os nossos documentos</h2>
      <p>
        Para continuar, leia e aceite os <RouterLink to="/termos" target="_blank">Termos de Uso</RouterLink> e a
        <RouterLink to="/privacidade" target="_blank">Política de Privacidade</RouterLink>.
      </p>
      <label class="check">
        <input v-model="accepted" type="checkbox" />
        <span>
          Li e aceito os Termos de Uso e a Política de Privacidade, e <strong>consinto com o tratamento dos meus dados
          de saúde</strong> (peso, metas, composição corporal e histórico alimentar) para as finalidades descritas.
        </span>
      </label>
      <div class="actions">
        <button class="btn" type="button" :disabled="!accepted || busy" @click="accept">Aceitar e continuar</button>
        <button class="btn ghost" type="button" :disabled="busy" @click="leave">Sair</button>
      </div>
      <p class="muted">Se não concordar, você pode sair e pedir a exclusão da conta por {{ LEGAL.contactEmail }}.</p>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { useToast } from 'vue-toastification';
import { useAuthStore } from '../stores/auth';
import { safeRedirect } from '../utils/redirect';
import { LEGAL } from '../legal';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const toast = useToast();
const accepted = ref(false);
const busy = ref(false);

async function accept() {
  busy.value = true;
  const ok = await auth.acceptConsent();
  busy.value = false;
  if (ok) router.replace(safeRedirect(route.query.redirect) || '/today');
  else toast.error(auth.error || 'Não foi possível registrar o aceite.');
}

function leave() {
  auth.logout();
  router.replace('/login');
}
</script>

<style scoped>
.consent-page {
  max-width: 520px;
  margin: 0 auto;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.check {
  display: flex;
  gap: 0.6rem;
  align-items: flex-start;
  font-size: 0.92rem;
}

.check input {
  margin-top: 0.25rem;
}

.actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.muted {
  margin: 0;
  font-size: 0.85rem;
}
</style>
