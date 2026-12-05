import { defineStore } from 'pinia';
import { deleteWeight, getWeights, saveWeight, setWeightGoal } from '../services/api';

export const useWeightStore = defineStore('weight', {
  state: () => ({
    entries: [], // [{ date, weightKg }] em ordem crescente de data
    goalWeightKg: null,
    profileWeightKg: null, // peso informado no cálculo da meta
    loaded: false,
    version: 0, // sobe a cada registro/remoção, para telas que dependem do peso recarregarem
    error: null,
  }),
  getters: {
    byDate: (state) => Object.fromEntries(state.entries.map((entry) => [entry.date, entry.weightKg])),
    latest: (state) => state.entries[state.entries.length - 1] || null,
  },
  actions: {
    async load(days = 90) {
      try {
        const data = await getWeights(days);
        this.entries = data.entries;
        this.goalWeightKg = data.goalWeightKg;
        this.profileWeightKg = data.profileWeightKg;
        this.error = null;
      } catch (err) {
        this.error = err?.response?.data?.error?.message || 'Erro ao carregar o peso';
      } finally {
        this.loaded = true;
      }
    },
    // Retorna null em sucesso ou a mensagem de erro.
    async save(date, weightKg) {
      try {
        const saved = await saveWeight(date, weightKg);
        const others = this.entries.filter((entry) => entry.date !== date);
        this.entries = [...others, saved].sort((a, b) => a.date.localeCompare(b.date));
        this.version += 1;
        return null;
      } catch (err) {
        return err?.response?.data?.error?.message || 'Não foi possível salvar o peso.';
      }
    },
    async remove(date) {
      try {
        await deleteWeight(date);
        this.entries = this.entries.filter((entry) => entry.date !== date);
        this.version += 1;
        return null;
      } catch (err) {
        return err?.response?.data?.error?.message || 'Não foi possível remover o peso.';
      }
    },
    async setGoal(goalWeightKg) {
      try {
        const data = await setWeightGoal(goalWeightKg);
        this.goalWeightKg = data.goalWeightKg;
        return null;
      } catch (err) {
        return err?.response?.data?.error?.message || 'Não foi possível salvar a meta de peso.';
      }
    },
  },
});
