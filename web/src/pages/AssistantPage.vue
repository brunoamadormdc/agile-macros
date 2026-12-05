<template>
  <section v-if="!auth.isPlus" class="page assistant-page">
    <div class="intro locked">
      <Lock :size="22" aria-hidden="true" />
      <h2>O assistente do app é do plano Plus</h2>
      <p>
        Descreva o que comeu em uma frase e o assistente monta o registro com calorias e macros do banco de
        alimentos, perguntando só o que for preciso. Nada entra no diário sem a sua confirmação.
      </p>
      <p class="wait">Você continua com o diário completo, a busca, o código de barras e o saldo semanal no plano Free.</p>
    </div>
    <RouterLink to="/connections" class="mcp-link">
      <Plug :size="20" aria-hidden="true" />
      <span>
        <strong>Grátis: use no Claude ou no ChatGPT</strong>
        <small>Conecte o MacroWeek e registre conversando com a IA que você já usa.</small>
      </span>
    </RouterLink>
  </section>

  <section v-else class="page assistant-page">
    <header class="head">
      <div>
        <h2>Assistente</h2>
        <p>Conte o que comeu e eu monto o registro com os números do banco de alimentos.</p>
      </div>
      <button v-if="assistant.messages.length" type="button" class="ghost" :disabled="assistant.running" @click="assistant.newConversation()">
        <Plus :size="16" aria-hidden="true" /> Nova
      </button>
    </header>
    <RouterLink to="/connections" class="mcp-link slim">
      <Plug :size="18" aria-hidden="true" />
      <span><strong>Usar no Claude ou no ChatGPT</strong></span>
    </RouterLink>

    <div ref="listEl" class="thread" aria-live="polite">
      <div v-if="!assistant.messages.length && !assistant.running" class="intro">
        <Sparkles :size="22" aria-hidden="true" />
        <p>
          Descreva uma refeição ou o dia todo. Posso fazer perguntas para acertar as quantidades,
          e nada vai para o diário até você confirmar.
        </p>
        <p class="wait">
          Leva alguns segundos (às vezes até um minuto): ele consulta o banco de alimentos.
          Você pode continuar usando o app enquanto isso, e avisamos quando estiver pronto.
        </p>
        <div class="examples">
          <button v-for="example in EXAMPLES" :key="example" type="button" @click="draftText = example">{{ example }}</button>
        </div>
      </div>

      <template v-for="(message, index) in assistant.messages" :key="index">
        <div v-if="message.role === 'user'" class="bubble user">{{ message.text }}</div>
        <div v-else-if="message.role === 'error'" class="bubble error" role="alert">
          <AlertCircle :size="18" aria-hidden="true" />
          <span>{{ message.text }}</span>
        </div>
        <div v-else class="assistant-turn">
          <div class="bubble bot">{{ clean(message.text) }}</div>
          <AssistantDraftCard
            v-if="message.draftId"
            :message="message"
            :busy="assistant.busyDraft === message.draftId"
            @confirm="assistant.confirm(message)"
            @discard="assistant.discard(message)"
          />
          <div v-if="message.quickReplies?.length && index === assistant.messages.length - 1 && !assistant.running" class="quick">
            <button v-for="reply in message.quickReplies" :key="reply" type="button" @click="submit(reply)">{{ reply }}</button>
          </div>
        </div>
      </template>

      <div v-if="assistant.running" class="bubble bot working" role="status">
        <Loader2 class="spin" :size="18" aria-hidden="true" />
        <div>
          <strong>{{ assistant.step }}…</strong>
          <small>{{ waitHint }}</small>
        </div>
      </div>
    </div>

    <form class="composer" @submit.prevent="submit(draftText)">
      <textarea
        v-model="draftText"
        rows="1"
        maxlength="1500"
        :placeholder="assistant.running ? 'Pode continuar usando o app; avisamos quando terminar' : 'Ex.: comi 2 pães e ovos no café'"
        :disabled="assistant.running"
        aria-label="Mensagem para o assistente"
        @keydown.enter.exact.prevent="submit(draftText)"
      />
      <button type="submit" class="send" :disabled="!draftText.trim() || assistant.running" aria-label="Enviar">
        <SendHorizontal :size="20" aria-hidden="true" />
      </button>
    </form>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { AlertCircle, Loader2, Lock, Plug, Plus, SendHorizontal, Sparkles } from '@lucide/vue';
import AssistantDraftCard from '../components/AssistantDraftCard.vue';
import { useAssistantStore } from '../stores/assistant';
import { useAuthStore } from '../stores/auth';

const assistant = useAssistantStore();
const auth = useAuthStore();
const draftText = ref('');
const listEl = ref(null);
const now = ref(Date.now());
let tick = null;

const EXAMPLES = [
  'No café da manhã comi 2 pães franceses, leite e ovos',
  'Hoje almocei arroz, feijão e frango grelhado',
  'Pesei 79,4 hoje',
  'Quanto ainda posso comer hoje?',
];

const elapsed = computed(() => (assistant.job?.startedAt ? Math.floor((now.value - assistant.job.startedAt) / 1000) : 0));
const waitHint = computed(() => {
  if (elapsed.value < 8) return 'Pode continuar navegando; eu aviso quando terminar.';
  if (elapsed.value < 30) return `${elapsed.value}s · conferindo os alimentos e as porções`;
  return `${elapsed.value}s · quase lá, às vezes demora um pouco mais`;
});

// O texto do modelo pode trazer **negrito** de markdown; a tela mostra texto simples.
const clean = (text) => String(text || '').replace(/\*\*/g, '');

async function scrollDown() {
  await nextTick();
  if (listEl.value) window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
}

async function submit(text) {
  const value = String(text || '').trim();
  if (!value || assistant.running) return;
  draftText.value = '';
  await assistant.send(value);
  scrollDown();
}

watch(() => assistant.messages.length, scrollDown);
watch(() => assistant.running, scrollDown);

onMounted(async () => {
  if (!auth.isPlus) return;
  await assistant.restore();
  assistant.markSeen();
  scrollDown();
  tick = setInterval(() => {
    now.value = Date.now();
  }, 1000);
});

// Resposta que chega com a tela aberta já conta como vista.
watch(() => assistant.unread, (unread) => unread && assistant.markSeen());

onBeforeUnmount(() => clearInterval(tick));
</script>

<style scoped>
.assistant-page {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 720px;
  margin: 0 auto;
  padding-bottom: 5.5rem;
}

.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 1rem;
}

.head h2 {
  margin: 0;
}

.head p {
  margin: 0.25rem 0 0;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.ghost {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.25rem;
  min-height: 40px;
  padding: 0 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-main);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.ghost:disabled {
  opacity: 0.5;
}

.mcp-link {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.875rem 1rem;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-lg);
  background: var(--color-bg-card);
  color: var(--color-text-main);
  text-decoration: none;
}

.mcp-link svg {
  flex-shrink: 0;
  color: var(--color-primary);
}

.mcp-link span {
  display: flex;
  flex-direction: column;
}

.mcp-link small {
  color: var(--color-text-muted);
}

.mcp-link.slim {
  padding: 0.5rem 0.875rem;
  font-size: 0.9rem;
}

.thread {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.intro {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  padding: 1rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-card);
}

.intro svg {
  color: var(--color-primary);
}

.intro p {
  margin: 0;
}

.intro .wait {
  color: var(--color-text-muted);
  font-size: 0.88rem;
}

.examples,
.quick {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.examples button,
.quick button {
  min-height: 40px;
  padding: 0.375rem 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-bg-body);
  color: var(--color-text-main);
  font: inherit;
  font-size: 0.9rem;
  text-align: left;
  cursor: pointer;
}

.quick {
  margin-top: 0.5rem;
}

.quick button {
  border-color: var(--color-primary);
  color: var(--color-primary-dark);
  font-weight: 600;
}

.bubble {
  max-width: 88%;
  padding: 0.625rem 0.875rem;
  border-radius: var(--radius-lg);
  line-height: 1.45;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.bubble.user {
  align-self: flex-end;
  border-bottom-right-radius: var(--radius-sm);
  background: var(--color-primary);
  color: #fff;
}

.bubble.bot {
  align-self: flex-start;
  border: 1px solid var(--color-border);
  border-bottom-left-radius: var(--radius-sm);
  background: var(--color-bg-card);
}

.bubble.error {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  align-self: flex-start;
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

.bubble.error svg {
  flex-shrink: 0;
  margin-top: 0.15rem;
}

.assistant-turn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
}

.assistant-turn :deep(.draft) {
  width: 100%;
}

.working {
  display: flex;
  align-items: flex-start;
  gap: 0.625rem;
}

.working svg {
  flex-shrink: 0;
  margin-top: 0.15rem;
  color: var(--color-primary);
}

.working div {
  display: flex;
  flex-direction: column;
}

.working small {
  color: var(--color-text-muted);
}

.spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.composer {
  position: fixed;
  right: 0;
  bottom: calc(64px + env(safe-area-inset-bottom, 0px));
  left: 0;
  z-index: 900;
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
  max-width: 720px;
  margin: 0 auto;
  padding: 0.625rem 0.75rem;
  background: color-mix(in srgb, var(--color-bg-body) 94%, transparent);
  backdrop-filter: blur(8px);
}

.composer textarea {
  flex: 1;
  min-height: 48px;
  max-height: 120px;
  padding: 0.75rem 1rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-card);
  color: var(--color-text-main);
  font: inherit;
  resize: none;
}

.send {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 48px;
  height: 48px;
  border: none;
  border-radius: 50%;
  background: var(--color-primary);
  color: #fff;
  cursor: pointer;
}

.send:disabled {
  opacity: 0.45;
  cursor: default;
}

@media (prefers-reduced-motion: reduce) {
  .spin {
    animation: none;
  }
}
</style>
