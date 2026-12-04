<template>
  <section class="page onboarding">
    <header class="intro">
      <p class="eyebrow">Bem-vindo ao MacroWeek</p>
      <h1>Vamos calcular a sua meta</h1>
      <p class="muted">Leva menos de um minuto e você pode mudar depois.</p>
    </header>

    <div class="card stack-form">
      <fieldset class="group">
        <legend>Qual é o seu objetivo?</legend>
        <div class="option-grid three">
          <button v-for="(goal, key) in GOALS" :key="key" type="button" class="option"
            :class="{ active: form.goal === key }" :aria-pressed="form.goal === key" @click="form.goal = key">
            <strong>{{ goal.label }}</strong>
            <small>{{ goal.hint }}</small>
          </button>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Sobre você</legend>
        <div class="option-grid two">
          <button type="button" class="option compact" :class="{ active: form.gender === 'female' }"
            :aria-pressed="form.gender === 'female'" @click="form.gender = 'female'">Mulher</button>
          <button type="button" class="option compact" :class="{ active: form.gender === 'male' }"
            :aria-pressed="form.gender === 'male'" @click="form.gender = 'male'">Homem</button>
        </div>
        <div class="field-row">
          <label class="field">
            Idade
            <input v-model.number="form.age" type="number" inputmode="numeric" min="14" max="100" placeholder="anos" />
          </label>
          <label class="field">
            Peso
            <input v-model.number="form.weight" type="number" inputmode="decimal" min="30" max="300" step="0.1"
              placeholder="kg" />
          </label>
          <label class="field">
            Altura
            <input v-model.number="form.height" type="number" inputmode="numeric" min="120" max="230"
              placeholder="cm" />
          </label>
        </div>
      </fieldset>

      <fieldset class="group">
        <legend>Quanto você se exercita?</legend>
        <div class="option-grid two">
          <button v-for="level in ACTIVITY_LEVELS" :key="level.value" type="button" class="option"
            :class="{ active: form.activity === level.value }" :aria-pressed="form.activity === level.value"
            @click="form.activity = level.value">
            <strong>{{ level.label }}</strong>
            <small>{{ level.hint }}</small>
          </button>
        </div>
      </fieldset>
    </div>

    <div class="card result" aria-live="polite">
      <template v-if="dailyTarget">
        <p class="result-label">Sua meta</p>
        <p class="result-value">{{ fmt(dailyTarget) }} <small>kcal por dia</small></p>
        <p class="muted">
          = {{ fmt(weeklyTarget) }} kcal por semana. O MacroWeek mede a sua <strong>semana</strong>, não cada dia:
          se um dia passar da meta, os outros se ajustam.
        </p>
      </template>
      <p v-else class="muted">Preencha idade, peso e altura para ver a sua meta.</p>

      <button type="button" class="primary-btn" :disabled="!dailyTarget || saving" @click="save">
        {{ saving ? 'Salvando…' : 'Começar a registrar' }}
      </button>
      <button type="button" class="skip" @click="skip">Pular por enquanto</button>
    </div>
  </section>
</template>

<script setup>
import { computed, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useToast } from 'vue-toastification';
import { setWeeklyTarget } from '../services/api';
import { ACTIVITY_LEVELS, GOALS, calculateDailyTarget } from '../utils/tdee';

const router = useRouter();
const toast = useToast();
const saving = ref(false);

const form = reactive({
  goal: 'maintain',
  gender: 'female',
  age: null,
  weight: null,
  height: null,
  activity: 1.375,
});

const dailyTarget = computed(() => calculateDailyTarget(form));
const weeklyTarget = computed(() => dailyTarget.value * 7);

const formatter = new Intl.NumberFormat('pt-BR');
const fmt = (value) => formatter.format(value);

async function save() {
  if (!dailyTarget.value || saving.value) return;
  saving.value = true;
  try {
    await setWeeklyTarget({ strategy: 'fixed_kcal', kcal: weeklyTarget.value });
    router.push('/today');
  } catch (error) {
    toast.error('Não foi possível salvar a meta. Tente de novo.');
  } finally {
    saving.value = false;
  }
}

function skip() {
  router.push('/today');
}
</script>

<style scoped>
.onboarding {
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.intro h1 {
  margin: 0.25rem 0;
  font-size: 1.5rem;
}

.intro p {
  margin: 0;
}

.stack-form {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

.group {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  border: none;
  min-width: 0;
}

.group legend {
  padding: 0;
  margin-bottom: 0.25rem;
  font-weight: 700;
}

.option-grid {
  display: grid;
  gap: 0.5rem;
}

.option-grid.three {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.option-grid.two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

@media (max-width: 480px) {
  .option-grid.three {
    grid-template-columns: 1fr;
  }
}

.option {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-height: 56px;
  padding: 0.75rem 0.875rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-main);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}

.option.compact {
  align-items: center;
  justify-content: center;
  min-height: 48px;
  font-weight: 600;
}

.option small {
  color: var(--color-text-muted);
  font-size: 0.75rem;
}

.option:hover {
  border-color: var(--color-border-hover);
}

.option.active {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
}

.option.active small {
  color: inherit;
}

.field-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.625rem;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
  font-size: 0.85rem;
  font-weight: 600;
}

.field input {
  min-height: 48px;
  font-size: 1rem;
  font-weight: 400;
}

.result {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.result p {
  margin: 0;
}

.result-label {
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.result-value {
  font-size: 2.5rem;
  font-weight: 800;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.result-value small {
  font-size: 1rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.primary-btn {
  min-height: 52px;
  margin-top: 0.5rem;
  border: none;
  border-radius: var(--radius-md);
  background: var(--color-primary);
  color: #fff;
  font: inherit;
  font-size: 1rem;
  font-weight: 700;
  cursor: pointer;
}

.primary-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.skip {
  align-self: center;
  padding: 0.5rem;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
</style>
