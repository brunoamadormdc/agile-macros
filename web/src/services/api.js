import axios from "axios";
import { getAnonId } from "../utils/anonId";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:4000",
});

api.interceptors.request.use((config) => {
  config.headers["X-Anon-Id"] = getAnonId();
  const token = localStorage.getItem("auth_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export function getDiary(date) {
  return api.get(`/api/diary/${date}`).then((res) => res.data);
}

export function addDiaryItem(date, payload) {
  return api.post(`/api/diary/${date}/items`, payload).then((res) => res.data);
}

export function deleteDiaryItem(date, index) {
  return api
    .delete(`/api/diary/${date}/items/${index}`)
    .then((res) => res.data);
}

export function updateDiaryItem(date, index, payload) {
  return api
    .put(`/api/diary/${date}/items/${index}`, payload)
    .then((res) => res.data);
}

export function getWeekSummary(date) {
  return api
    .get("/api/week/summary", { params: { date } })
    .then((res) => res.data);
}

export function searchFoods(query) {
  // Point to the new backend endpoint for FoodItems search
  return api
    .get("/api/food-items/search", { params: { q: query } })
    .then((res) => res.data.items);
}

// Peso corporal: histórico, registro por dia e meta de peso.
export function getWeights(days = 90) {
  return api.get("/api/weight", { params: { days } }).then((res) => res.data);
}

export function saveWeight(date, weightKg) {
  return api.put(`/api/weight/${date}`, { weightKg }).then((res) => res.data);
}

export function deleteWeight(date) {
  return api.delete(`/api/weight/${date}`).then((res) => res.data);
}

export function setWeightGoal(goalWeightKg) {
  return api.put("/api/weight-goal", { goalWeightKg }).then((res) => res.data);
}

// Primeiros passos: progresso do checklist e ações do fluxo guiado.
export function getOnboarding() {
  return api.get("/api/onboarding").then((res) => res.data);
}

// action: "complete" | "skip" | "dismiss_checklist"
export function updateOnboarding(action, step) {
  return api.post("/api/onboarding", { action, step }).then((res) => res.data);
}

// Produto por código de barras (catálogo ou Open Food Facts). 404 se não existir.
export function lookupBarcode(code) {
  return api.get(`/api/foods/barcode/${code}`).then((res) => res.data.item);
}

// Proposta de macros lida da foto do rótulo; { label, remaining }.
export function readFoodLabel(image) {
  return api.post("/api/foods/label", { image }).then((res) => res.data);
}

// Cria um alimento do catálogo (macros por 100 g/ml) já conferido pelo usuário.
export function createFoodItem(payload) {
  return api.post("/api/food-items", payload).then((res) => res.data.item);
}

export function getRecentFoods() {
  return api.get("/api/foods/recent").then((res) => res.data);
}

export function getPresets() {
  return api.get("/api/presets").then((res) => res.data);
}

export function copyDiaryRange(date, payload) {
  return api
    .post(`/api/diary/${date}/copy-range`, payload)
    .then((res) => res.data);
}

export function getWeeklyTarget() {
  return api.get("/api/targets/weekly").then((res) => res.data);
}

// Salva só o perfil físico; a meta semanal não muda.
export function saveProfileOnly(profile) {
  return api.post("/api/targets/profile", { profile }).then((res) => res.data);
}

export function setWeeklyTarget(payload) {
  return api.post("/api/targets/weekly", payload).then((res) => res.data);
}

// Auth Methods
export function login(email, password) {
  return api
    .post("/api/auth/login", { email, password })
    .then((res) => res.data);
}

export function register(email, password) {
  return api
    .post("/api/auth/register", { email, password })
    .then((res) => res.data);
}

export function forgotPassword(email) {
  return api
    .post("/api/auth/forgot-password", { email })
    .then((res) => res.data);
}

export function resetPassword(token, password) {
  return api
    .post("/api/auth/reset-password", { token, password })
    .then((res) => res.data);
}

export default api;

// Assistente de registro: a mensagem vira uma tarefa em segundo plano.
export function sendAssistantMessage(message, conversationId, today) {
  return api
    .post("/api/assistant/chat", { message, conversationId, today })
    .then((res) => res.data.job);
}

export function getAssistantJob(id) {
  return api.get(`/api/assistant/jobs/${id}`).then((res) => res.data.job);
}

export function getCurrentAssistantJob() {
  return api.get("/api/assistant/jobs/current").then((res) => res.data.job);
}

export function markAssistantJobSeen(id) {
  return api.post(`/api/assistant/jobs/${id}/seen`);
}

export function getAssistantConversation(id) {
  return api.get(`/api/assistant/conversations/${id}`).then((res) => res.data);
}

export function getAssistantDraft(id) {
  return api.get(`/api/assistant/drafts/${id}`).then((res) => res.data);
}

export function confirmAssistantDraft(id) {
  return api.post(`/api/assistant/drafts/${id}/confirm`).then((res) => res.data);
}

export function discardAssistantDraft(id) {
  return api.delete(`/api/assistant/drafts/${id}`).then((res) => res.data);
}

// Conector MCP (Claude, ChatGPT): consentimento OAuth e conexões ativas.
// Cookies: o pedido está ligado ao navegador que abriu o /oauth/authorize (cookie HttpOnly).
export function getOAuthRequest(id) {
  return api.get(`/api/oauth/requests/${id}`, { withCredentials: true }).then((res) => res.data);
}

export function decideOAuthRequest(id, approve, acknowledgeUnverified = false) {
  return api
    .post(`/api/oauth/requests/${id}/decision`, { approve, acknowledgeUnverified }, { withCredentials: true })
    .then((res) => res.data.redirectTo);
}

export function getConnections() {
  return api.get("/api/oauth/connections").then((res) => res.data);
}

export function revokeConnection(id) {
  return api.delete(`/api/oauth/connections/${id}`);
}

// Conta (LGPD): baixar uma cópia dos dados e excluir a conta definitivamente.
export function exportAccount() {
  return api.get("/api/account/export", { responseType: "blob" }).then((res) => res.data);
}

export function deleteAccount(password) {
  return api
    .delete("/api/account", { data: { password, confirm: "EXCLUIR" } })
    .then((res) => res.data);
}
