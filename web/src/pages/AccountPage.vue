<template>
  <section class="page account-page">
    <div class="card">
      <h2>Minha conta</h2>
      <p class="muted">Conectado como <strong>{{ auth.user?.email }}</strong></p>
    </div>

    <div class="card">
      <h3>Seus dados</h3>
      <p>
        Baixe uma cópia de tudo o que guardamos sobre você (diário, peso, metas, refeições salvas, conversas do
        assistente e conexões) em um arquivo JSON. As senhas e as credenciais de acesso não fazem parte dele.
      </p>
      <div class="actions">
        <button class="btn" type="button" :disabled="exporting" @click="download">
          {{ exporting ? 'Preparando…' : 'Baixar meus dados' }}
        </button>
      </div>
    </div>

    <div class="card danger-zone">
      <h3>Excluir minha conta</h3>
      <p>
        Apagamos da nossa base, <strong>de forma definitiva e irreversível</strong>: a conta e a senha, o diário, o
        peso e a gordura corporal, as metas, as refeições salvas, as conversas e rascunhos do assistente, as conexões
        com aplicativos de IA e os eventos de uso. Alimentos que você cadastrou na base compartilhada permanecem, sem
        ligação com você. Baixe seus dados antes, se quiser guardá-los.
      </p>
      <p class="muted">Se você tem uma assinatura Plus ativa, cancele-a antes de excluir a conta.</p>

      <form class="form" @submit.prevent="remove">
        <label class="field">
          <span>Sua senha</span>
          <input v-model="password" type="password" autocomplete="current-password" required />
        </label>
        <label class="field">
          <span>Digite <strong>EXCLUIR</strong> para confirmar</span>
          <input v-model="confirmText" type="text" autocomplete="off" autocapitalize="characters" />
        </label>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
        <div class="actions">
          <button class="btn danger" type="submit" :disabled="!canDelete">
            {{ deleting ? 'Excluindo…' : 'Excluir minha conta' }}
          </button>
        </div>
      </form>
    </div>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useToast } from 'vue-toastification';
import { useAuthStore } from '../stores/auth';
import { deleteAccount, exportAccount } from '../services/api';

const auth = useAuthStore();
const router = useRouter();
const toast = useToast();

const exporting = ref(false);
const deleting = ref(false);
const password = ref('');
const confirmText = ref('');
const error = ref('');

const canDelete = computed(() => !!password.value && confirmText.value.trim() === 'EXCLUIR' && !deleting.value);

// Com responseType blob, mensagens de erro também chegam como Blob; lê o JSON para mostrar o texto.
async function messageOf(err, fallback) {
  const data = err?.response?.data;
  try {
    const body = data instanceof Blob ? JSON.parse(await data.text()) : data;
    return body?.error?.message || fallback;
  } catch {
    return fallback;
  }
}

async function download() {
  exporting.value = true;
  try {
    const blob = await exportAccount();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `macroweek-dados-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('Download iniciado.');
  } catch (err) {
    toast.error(await messageOf(err, 'Não foi possível baixar os dados.'));
  } finally {
    exporting.value = false;
  }
}

async function remove() {
  if (!canDelete.value) return;
  deleting.value = true;
  error.value = '';
  try {
    await deleteAccount(password.value);
    auth.logout();
    toast.success('Conta excluída. Seus dados foram apagados.');
    router.replace('/login');
  } catch (err) {
    error.value = await messageOf(err, 'Não foi possível excluir a conta.');
  } finally {
    deleting.value = false;
    password.value = '';
  }
}
</script>

<style scoped>
.account-page {
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
}

.card h2,
.card h3,
.card p {
  margin: 0;
}

.muted {
  font-size: 0.88rem;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 0.8rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  font-size: 0.92rem;
}

.actions {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.danger-zone {
  border: 1px solid var(--color-danger);
}

.danger-zone h3 {
  color: var(--color-danger);
}

.btn.danger {
  background: var(--color-danger);
  border-color: var(--color-danger);
  color: #fff;
}

.error {
  margin: 0;
  color: var(--color-danger);
  font-size: 0.9rem;
}
</style>
