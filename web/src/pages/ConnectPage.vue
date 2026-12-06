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
        <h2 v-if="info.kind === 'blog'">Conectar o {{ info.clientName }} ao publicador do blog?</h2>
        <h2 v-else>Conectar o {{ info.clientName }} ao MacroWeek?</h2>
        <p class="who">Você está conectado como <strong>{{ auth.user?.email }}</strong>.</p>

        <div v-if="info.trust !== 'verified'" class="warning" role="alert">
          <ShieldAlert :size="20" aria-hidden="true" />
          <div>
            <strong v-if="info.trust === 'local'">Aplicativo no seu computador, não verificado.</strong>
            <strong v-else>Aplicativo não verificado.</strong>
            <p>
              O MacroWeek não reconhece este aplicativo e o nome dele pode ser qualquer um.
              Ele receberá o acesso em <strong>{{ info.redirectHost }}</strong>.
              Só continue se foi <strong>você</strong> quem pediu esta conexão agora, em um assistente que você usa.
              Se alguém mandou este link, cancele.
            </p>
            <label class="ack">
              <input v-model="acknowledged" type="checkbox" />
              <span>Fui eu que iniciei esta conexão e confio em {{ info.redirectHost }}.</span>
            </label>
          </div>
        </div>

        <div v-if="info.kind === 'blog' && !info.allowed" class="warning" role="alert">
          <ShieldAlert :size="20" aria-hidden="true" />
          <div>
            <strong>Somente administradores.</strong>
            <p>A sua conta não tem permissão para conectar o publicador do blog. Cancele e volte ao assistente.</p>
          </div>
        </div>

        <p class="can-title">O {{ info.clientName }} poderá, em seu nome:</p>
        <ul v-if="info.kind === 'blog'" class="can">
          <li><Check :size="16" aria-hidden="true" /> Criar, editar e revisar artigos do blog do MacroWeek (rascunhos)</li>
          <li><Check :size="16" aria-hidden="true" /> Publicar, agendar e despublicar artigos, com confirmação em dois passos</li>
          <li><Check :size="16" aria-hidden="true" /> Consultar a Tabela TACO e a calculadora para embasar os textos</li>
          <li class="no"><ShieldAlert :size="16" aria-hidden="true" /> Não acessa o diário alimentar de nenhum usuário</li>
        </ul>
        <ul v-else class="can">
          <li><Check :size="16" aria-hidden="true" /> Ler o seu diário, o saldo semanal, as metas, o peso e a gordura corporal</li>
          <li><Check :size="16" aria-hidden="true" /> Registrar e alterar refeições (o MacroWeek mostra um rascunho e o assistente deve pedir a sua confirmação)</li>
          <li><Check :size="16" aria-hidden="true" /> Registrar o seu peso e gordura corporal, definir metas e criar refeições salvas</li>
          <li><Check :size="16" aria-hidden="true" /> Apagar registros de peso, de gordura corporal e refeições salvas</li>
        </ul>
        <p class="note">
          O assistente age por conta própria durante a conversa: confira o que ele propõe antes de confirmar.
          Você pode desconectar a qualquer momento em <RouterLink to="/connections">Conexões</RouterLink>;
          o acesso termina de imediato.
        </p>

        <div class="actions">
          <button type="button" class="btn" :disabled="busy || (info.kind === 'blog' && !info.allowed) || (info.trust !== 'verified' && !acknowledged)" @click="decide(true)">Permitir</button>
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
const acknowledged = ref(false);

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
    window.location.href = await decideOAuthRequest(String(route.query.request), approve, acknowledged.value);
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

.warning {
  display: flex;
  gap: 0.6rem;
  padding: 0.75rem;
  border-radius: 8px;
  border: 1px solid var(--color-warning, #d99a00);
  background: rgba(217, 154, 0, 0.12);
  font-size: 0.9rem;
}

.warning p {
  margin: 0.25rem 0 0.5rem;
}

.warning svg {
  flex-shrink: 0;
  color: var(--color-warning, #d99a00);
}

.ack {
  display: flex;
  gap: 0.5rem;
  align-items: flex-start;
}
</style>
