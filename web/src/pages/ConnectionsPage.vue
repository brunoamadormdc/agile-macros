<template>
  <section class="page connections-page">
    <header>
      <h2>Usar no Claude ou no ChatGPT</h2>
      <p class="muted">
        Conecte o MacroWeek e registre refeições conversando com a IA que você já usa. Disponível para todos os
        planos, e o uso da IA fica na sua assinatura do Claude ou do ChatGPT.
      </p>
    </header>

    <div class="card">
      <h3>Endereço do conector</h3>
      <div class="url-row">
        <code>{{ mcpUrl }}</code>
        <button type="button" class="btn ghost small" @click="copy">
          <Check v-if="copied" :size="16" aria-hidden="true" />
          <Copy v-else :size="16" aria-hidden="true" />
          {{ copied ? 'Copiado' : 'Copiar' }}
        </button>
      </div>

      <h3>Como conectar</h3>
      <ol class="steps">
        <li><strong>Claude:</strong> Configurações → Conectores → Adicionar conector personalizado, e cole o endereço.</li>
        <li><strong>ChatGPT:</strong> Configurações → Apps/Conectores → modo desenvolvedor → criar, escolhendo OAuth, e cole o endereço.</li>
        <li>Entre com a sua conta do MacroWeek quando pedir e toque em Permitir.</li>
        <li>Converse: “registra no café da manhã 2 pães e 2 ovos cozidos”. O rascunho só entra no diário quando você confirma.</li>
      </ol>
    </div>

    <div class="card">
      <h3>Aplicativos conectados</h3>
      <p v-if="loading" class="muted">Carregando…</p>
      <p v-else-if="!connections.length" class="muted">Nenhum aplicativo conectado.</p>
      <ul v-else class="list">
        <li v-for="item in connections" :key="item.id">
          <div>
            <strong>{{ item.name }}</strong>
            <small>Conectado em {{ formatDate(item.connectedAt) }}<template v-if="item.lastUsedAt"> · usado em {{ formatDate(item.lastUsedAt) }}</template></small>
          </div>
          <button type="button" class="btn ghost small danger" :disabled="busyId === item.id" @click="disconnect(item)">
            Desconectar
          </button>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { Check, Copy } from '@lucide/vue';
import { useToast } from 'vue-toastification';
import { getConnections, revokeConnection } from '../services/api';

const toast = useToast();
const mcpUrl = ref('');
const connections = ref([]);
const loading = ref(true);
const busyId = ref(null);
const copied = ref(false);

async function load() {
  try {
    const data = await getConnections();
    mcpUrl.value = data.mcpUrl;
    connections.value = data.connections;
  } catch {
    toast.error('Não foi possível carregar as conexões.');
  } finally {
    loading.value = false;
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(mcpUrl.value);
    copied.value = true;
    setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    toast.error('Copie o endereço manualmente.');
  }
}

async function disconnect(item) {
  busyId.value = item.id;
  try {
    await revokeConnection(item.id);
    connections.value = connections.value.filter((c) => c.id !== item.id);
    toast.success(`${item.name} desconectado.`);
  } catch {
    toast.error('Não foi possível desconectar.');
  } finally {
    busyId.value = null;
  }
}

const formatDate = (value) => new Date(value).toLocaleDateString('pt-BR');

onMounted(load);
</script>

<style scoped>
.connections-page {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 720px;
  margin: 0 auto;
}

header h2 {
  margin: 0;
}

.card h3 {
  margin: 0 0 0.5rem;
  font-size: 1rem;
}

.card h3:not(:first-child) {
  margin-top: 1.25rem;
}

.url-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-body);
}

code {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 0.85rem;
}

.steps {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin: 0;
  padding-left: 1.25rem;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}

.list li div {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.list small {
  color: var(--color-text-muted);
}

.danger {
  color: var(--color-danger);
}
</style>
