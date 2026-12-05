import { defineStore } from "pinia";
import api from "../services/api";

// Prefere o primeiro motivo de validação do servidor (ex.: regra da senha).
function errorMessage(err, fallback) {
  const error = err?.response?.data?.error;
  return error?.details?.[0]?.message || error?.message || fallback;
}

function getStoredToken() {
  return localStorage.getItem("auth_token");
}

function setStoredToken(token) {
  if (token) {
    localStorage.setItem("auth_token", token);
  } else {
    localStorage.removeItem("auth_token");
  }
}

export const useAuthStore = defineStore("auth", {
  state: () => ({
    token: getStoredToken(),
    user: null,
    loading: false,
    error: null,
  }),
  getters: {
    isAuthenticated: (state) => Boolean(state.token),
    credits: (state) => state.user?.credits ?? 0,
    isAdmin: (state) => Boolean(state.user?.isAdmin),
    isPlus: (state) => state.user?.plan === "plus",
  },
  actions: {
    async login(credentials) {
      this.loading = true;
      this.error = null;
      try {
        const { data } = await api.post("/api/auth/login", credentials);
        this.token = data.token;
        this.user = data.user;
        setStoredToken(data.token);
        return true;
      } catch (err) {
        this.error = errorMessage(err, "Erro ao entrar");
        return false;
      } finally {
        this.loading = false;
      }
    },
    async register(credentials) {
      this.loading = true;
      this.error = null;
      try {
        const { data } = await api.post("/api/auth/register", credentials);
        this.token = data.token;
        this.user = data.user;
        setStoredToken(data.token);
        return true;
      } catch (err) {
        this.error = errorMessage(err, "Erro ao cadastrar");
        return false;
      } finally {
        this.loading = false;
      }
    },
    async acceptConsent() {
      this.error = null;
      try {
        await api.post("/api/auth/consent", { acceptTerms: true });
        if (this.user) this.user.needsConsent = false;
        return true;
      } catch (err) {
        this.error = errorMessage(err, "Erro ao registrar o aceite");
        return false;
      }
    },
    async fetchMe() {
      if (!this.token) {
        return false;
      }
      try {
        const { data } = await api.get("/api/auth/me");
        this.user = data.user;
        return true;
      } catch (err) {
        this.logout();
        return false;
      }
    },
    logout() {
      this.token = null;
      this.user = null;
      setStoredToken(null);
    },
  },
});
