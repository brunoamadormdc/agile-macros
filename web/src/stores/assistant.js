import { defineStore } from 'pinia';
import {
  confirmAssistantDraft,
  discardAssistantDraft,
  getAssistantConversation,
  getAssistantDraft,
  getAssistantJob,
  getCurrentAssistantJob,
  markAssistantJobSeen,
  sendAssistantMessage,
} from '../services/api';
import { toISODateLocal } from '../utils/date';
import { useDiaryStore } from './diary';
import { useWeekStore } from './week';
import { useWeightStore } from './weight';

const CONVERSATION_KEY = 'assistant_conversation';
const POLL_MS = 2000;

let timer = null;

function errorMessage(err, fallback) {
  return err?.response?.data?.error?.message || fallback;
}

// O assistente roda no servidor como tarefa: a tela só acompanha o andamento,
// então o usuário pode navegar pelo app enquanto ele trabalha.
export const useAssistantStore = defineStore('assistant', {
  state: () => ({
    conversationId: localStorage.getItem(CONVERSATION_KEY) || null,
    // { role: 'user'|'assistant'|'error', text, quickReplies, draftId, draftStatus, draft, result }
    messages: [],
    job: null, // { id, status, step, startedAt } da rodada em andamento
    unread: false, // há resposta que o usuário ainda não viu
    unreadJobId: null,
    loaded: false,
    busyDraft: null,
  }),
  getters: {
    running: (state) => state.job?.status === 'running',
    step: (state) => state.job?.step || '',
    // Rascunho aguardando confirmação (para o aviso global).
    hasPendingDraft: (state) => state.messages.some((m) => m.draftStatus === 'pending'),
  },
  actions: {
    // Ao entrar no app: retoma a conversa e a rodada em andamento, se houver.
    async restore() {
      if (this.loaded) return;
      this.loaded = true;
      try {
        const current = await getCurrentAssistantJob();
        if (current?.result?.conversationId && !this.conversationId) {
          this.setConversation(current.result.conversationId);
        }
        if (this.conversationId) await this.loadConversation();
        if (current?.status === 'running') {
          this.job = { id: current.id, status: 'running', step: current.step, startedAt: Date.parse(current.createdAt) };
          this.poll();
        } else if (current?.status === 'done' && !current.seen) {
          this.unread = true;
          this.unreadJobId = current.id;
        }
      } catch {
        // sem assistente (ou sem rede): o app segue normal
      }
    },
    setConversation(id) {
      this.conversationId = id;
      if (id) localStorage.setItem(CONVERSATION_KEY, id);
      else localStorage.removeItem(CONVERSATION_KEY);
    },
    async loadConversation() {
      try {
        const data = await getAssistantConversation(this.conversationId);
        this.messages = data.messages.map((m) => ({
          role: m.role,
          text: m.text,
          quickReplies: m.quickReplies || [],
          draftId: m.draftId || null,
          draftStatus: m.draftStatus || null,
          draft: null,
        }));
        await Promise.all(
          this.messages
            .filter((m) => m.draftStatus === 'pending')
            .map(async (m) => {
              try {
                m.draft = await getAssistantDraft(m.draftId);
              } catch {
                m.draftStatus = 'expired';
              }
            }),
        );
      } catch {
        // conversa expirou: começa outra
        this.setConversation(null);
        this.messages = [];
      }
    },
    async send(text) {
      const message = text.trim();
      if (!message || this.running) return;
      this.messages.forEach((m) => {
        m.quickReplies = [];
      });
      this.messages.push({ role: 'user', text: message });
      try {
        const job = await sendAssistantMessage(message, this.conversationId || undefined, toISODateLocal());
        this.job = { id: job.id, status: 'running', step: job.step, startedAt: Date.now() };
        this.poll();
      } catch (err) {
        this.messages.push({ role: 'error', text: errorMessage(err, 'Não consegui enviar a mensagem. Tente de novo.') });
      }
    },
    poll() {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (!this.job) return;
        try {
          const job = await getAssistantJob(this.job.id);
          if (job.status === 'running') {
            this.job.step = job.step;
            this.poll();
            return;
          }
          this.finish(job);
        } catch (err) {
          if (err?.response?.status === 401) return;
          this.poll(); // falha de rede passageira: tenta de novo
        }
      }, POLL_MS);
    },
    finish(job) {
      const finishedId = job.id;
      this.job = null;
      if (job.status === 'error') {
        this.messages.push({ role: 'error', text: job.error || 'O assistente não conseguiu responder.' });
      } else {
        const { conversationId, reply, draft } = job.result;
        this.setConversation(conversationId);
        this.messages.push({
          role: 'assistant',
          text: reply.message,
          quickReplies: reply.quickReplies || [],
          draftId: draft?.draft_id || null,
          draftStatus: draft ? 'pending' : null,
          draft: draft || null,
        });
      }
      this.unread = true;
      this.unreadJobId = finishedId;
    },
    // A tela do chat chama quando o usuário viu a resposta.
    markSeen() {
      if (!this.unread) return;
      const id = this.unreadJobId;
      this.unread = false;
      this.unreadJobId = null;
      if (id) markAssistantJobSeen(id).catch(() => {});
    },
    async refreshDiary() {
      const diary = useDiaryStore();
      const week = useWeekStore();
      const weight = useWeightStore();
      if (diary.selectedDate) {
        await diary.loadDiary(diary.selectedDate);
        await week.loadWeekSummary(diary.selectedDate);
      }
      if (weight.loaded) await weight.load();
    },
    async confirm(message) {
      if (this.busyDraft) return;
      this.busyDraft = message.draftId;
      try {
        const result = await confirmAssistantDraft(message.draftId);
        message.draftStatus = 'confirmed';
        message.confirmed = result;
        await this.refreshDiary();
      } catch (err) {
        const text = errorMessage(err, 'Não consegui confirmar o rascunho.');
        message.draftStatus = err?.response?.status === 404 || err?.response?.status === 409 ? 'expired' : message.draftStatus;
        this.messages.push({ role: 'error', text });
      } finally {
        this.busyDraft = null;
      }
    },
    async discard(message) {
      if (this.busyDraft) return;
      this.busyDraft = message.draftId;
      try {
        await discardAssistantDraft(message.draftId);
        message.draftStatus = 'discarded';
      } catch {
        message.draftStatus = 'expired';
      } finally {
        this.busyDraft = null;
      }
    },
    newConversation() {
      if (this.running) return;
      this.setConversation(null);
      this.messages = [];
    },
    // Ao sair da conta: nada do assistente fica na memória.
    reset() {
      clearTimeout(timer);
      this.setConversation(null);
      this.messages = [];
      this.job = null;
      this.unread = false;
      this.unreadJobId = null;
      this.loaded = false;
    },
  },
});
