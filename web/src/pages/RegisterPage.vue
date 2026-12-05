<template>
  <section class="page auth-page">
    <div class="card auth-card">

      <h2>Criar conta</h2>
      <label class="field">
        Email
        <input v-model="form.email" type="email" placeholder="voce@email.com" autocomplete="email" />
      </label>
      <label class="field">
        Senha
        <input v-model="form.password" type="password" placeholder="Crie uma senha" autocomplete="new-password" />
      </label>

      <ul class="rules" aria-label="Requisitos da senha">
        <li v-for="rule in rules" :key="rule.label" :class="{ ok: rule.ok }">
          <component :is="rule.ok ? Check : Dot" :size="14" aria-hidden="true" /> {{ rule.label }}
        </li>
      </ul>

      <label class="consent">
        <input v-model="form.acceptTerms" type="checkbox" />
        <span>
          Li e aceito os <RouterLink to="/termos" target="_blank">Termos de Uso</RouterLink> e a
          <RouterLink to="/privacidade" target="_blank">Política de Privacidade</RouterLink>, e
          <strong>consinto com o tratamento dos meus dados de saúde</strong> (peso, metas, composição corporal e
          histórico alimentar) para as finalidades descritas.
        </span>
      </label>

      <button class="btn" type="button" :disabled="!canSubmit" @click="handleRegister">
        Cadastrar
      </button>
      <p class="muted">
        Ja tem conta?
        <RouterLink to="/login">Entrar</RouterLink>
      </p>
    </div>
  </section>
</template>



<style scoped>
.auth-logo {
  width: 120px;
  margin: 0 auto 1rem;
  display: block;
}

.eyebrow {
  text-align: center;
}

h2 {
  text-align: center;
}

.rules {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.25rem 0.75rem;
  margin: 0.5rem 0 0;
  padding: 0;
  list-style: none;
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.rules li {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.rules li.ok {
  color: var(--color-success);
}

@media (max-width: 420px) {
  .rules {
    grid-template-columns: 1fr;
  }
}
</style>

<script setup>
import { Check, Dot } from '@lucide/vue';
import { computed, reactive } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { safeRedirect } from '../utils/redirect';
import { useToast } from 'vue-toastification';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const route = useRoute();
const toast = useToast();
const authStore = useAuthStore();

const form = reactive({
  email: '',
  password: '',
  acceptTerms: false,
});

// Mesmas regras que o servidor aplica (authSchema em server/src/routes/index.js).
const rules = computed(() => [
  { label: 'Mínimo de 8 caracteres', ok: form.password.length >= 8 },
  { label: 'Uma letra maiúscula', ok: /[A-Z]/.test(form.password) },
  { label: 'Um número', ok: /[0-9]/.test(form.password) },
  { label: 'Um símbolo (@, #, !…)', ok: /[^A-Za-z0-9]/.test(form.password) },
]);

const canSubmit = computed(() =>
  form.email && form.acceptTerms && rules.value.every((rule) => rule.ok) && !authStore.loading,
);

async function handleRegister() {
  const ok = await authStore.register(form);
  if (ok) {
    toast.success('Conta criada!');
    router.push(safeRedirect(route.query.redirect) || '/welcome');
  } else if (authStore.error) {
    toast.error(authStore.error);
  }
}
</script>
