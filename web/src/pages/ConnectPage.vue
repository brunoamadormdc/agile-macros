<template>
  <section class="page connect-page">
    <div class="card">
      <template v-if="loading">
        <p class="muted">Carregando pedido…</p>
      </template>

      <template v-else-if="error">
        <ShieldAlert :size="28" aria-hidden="true" />
        <h2>Não foi possível continuar</h2>
        <p>{{ error }}</p>
        <RouterLink class="btn ghost" to="/connections">Ver conexões</RouterLink>
      </template>

      <template v-else>
        <Plug :size="28" aria-hidden="true" />
        <h2>Conectar o {{ info.clientName }} ao MacroWeek?</h2>
        <p class="who">Você está conectado como <strong>{{ auth.user?.email }}</strong>.</p>

        <p class="can-title">O {{ info.clientName }} poderá:</p>
        <ul class="can">
          <li><Check :size="16" aria-hidden="true" /> Ver o seu diário e o saldo semanal</li>
          <li><Check :size="16" aria-hidden="true" /> Buscar alimentos no banco do MacroWeek</li>
          <li><Check :size="16" aria-hidden="true" /> Propor registros de refeições e de peso, que só entram no diário depois da sua confirmação na conversa</li>
        </ul>
        <p class="note">
          Você pode desconectar a qualquer momento em <RouterLink to="/connections">Conexões</RouterLink>.
          O acesso termina de imediato.
        </p>

        <div class="actions">
          <button type="button" class="btn" :disabled="busy" @click="decide(true)">Permitir</button>
          <button type="button" class="btn ghost" :disabled="busy" @click="decide(false)">Cancelar</button>
        </div>
        <p class="host">Você voltará para {{ info.redirectHost }}.</p>
      </template>
    </div>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { Check, Plug, ShieldAlert } from '@lucide/vue';
import { decideOAuthRequest, getOAuthRequest } from '../services/api';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const auth = useAuthStore();
const info = ref(null);
const loading = ref(true);
const busy = ref(false);
const error = ref('');

onMounted(async () => {
  const id = String(route.query.request || '');
  try {
    info.value = await getOAuthRequest(id);
  } catch (err) {
    error.value = err?.response?.data?.error?.message || 'Pedido de conexão inválido.';
  } finally {
    loading.value = false;
  }
});

async function decide(approve) {
  busy.value = true;
  try {
    // O servidor devolve o endereço do aplicativo com o código (ou o erro) e o estado.
    window.location.href = await decideOAuthRequest(String(route.query.request), approve);
  } catch (err) {
    busy.value = false;
    error.value = err?.response?.data?.error?.message || 'Não foi possível concluir. Tente de novo.';
  }
}
</script>

<style scoped>
.connect-page {
  max-width: 480px;
  margin: 0 auto;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.card > svg {
  color: var(--color-primary);
}

h2 {
  margin: 0;
}

.who,
.host,
.note {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.can-title {
  margin: 0.5rem 0 0;
  font-weight: 700;
}

.can {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.can li {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
}

.can svg {
  flex-shrink: 0;
  margin-top: 0.2rem;
  color: var(--color-primary);
}

.actions {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.5rem;
}

.actions .btn {
  flex: 1;
}
</style>
