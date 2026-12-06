<template>
  <div class="planner">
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

      <fieldset v-if="paces.length > 1" class="group">
        <legend>{{ form.goal === 'lose' ? 'Em que ritmo?' : 'Quão rápido?' }}</legend>
        <div class="option-grid three">
          <button v-for="option in paces" :key="option.value" type="button" class="option"
            :class="{ active: form.pace === option.value }" :aria-pressed="form.pace === option.value"
            @click="form.pace = option.value">
            <strong>{{ option.label }}</strong>
            <small>{{ option.hint }}</small>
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
            <input v-model.number="form.age" type="number" inputmode="numeric" min="18" max="100" placeholder="anos" />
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

        <label class="field bf-field">
          Gordura corporal <span class="optional">(opcional)</span>
          <input v-model.number="form.bodyFat" type="number" inputmode="decimal" min="3" max="60" step="0.1"
            placeholder="%" />
          <small class="muted">
            Se você sabe (bioimpedância, adipômetro, DEXA), o cálculo usa a sua massa magra e fica mais preciso,
            principalmente para quem tem pouca gordura. Se não sabe, deixe em branco.
          </small>
          <small v-if="bodyFatInvalid" class="warn">Informe um valor entre 3% e 60%, ou deixe em branco.</small>
        </label>
        <details class="bf-help">
          <summary>Não sei o meu percentual</summary>
          <ul>
            <li v-for="row in bodyFatReference" :key="row.range"><b>{{ row.range }}</b> · {{ row.label }}</li>
          </ul>
          <small class="muted">Faixas aproximadas, só como referência visual.</small>
        </details>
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
      <template v-if="plan">
        <p class="result-label">Sua meta</p>
        <p class="result-value">{{ fmt(plan.target) }} <small>kcal por dia</small></p>
        <p class="muted">
          = {{ fmt(weeklyTarget) }} kcal por semana. O MacroWeek mede a sua <strong>semana</strong>, não cada dia:
          se um dia passar da meta, os outros se ajustam.
        </p>

        <ul v-if="plan.notes.length" class="notes">
          <li v-for="note in plan.notes" :key="note">{{ note }}</li>
        </ul>

        <div v-if="includeMacros" class="macro-row" aria-label="Macros por dia">
          <label>
            <small>Proteína (g)</small>
            <input v-model.number="macros.p" type="number" inputmode="numeric" min="0" step="5" />
          </label>
          <label>
            <small>Carboidrato (g)</small>
            <input v-model.number="macros.c" type="number" inputmode="numeric" min="0" step="5" />
          </label>
          <label>
            <small>Gordura (g)</small>
            <input v-model.number="macros.f" type="number" inputmode="numeric" min="0" step="5" />
          </label>
        </div>
        <p v-if="includeMacros" class="macro-total" :class="{ over: overTarget }">
          Total dos macros: {{ fmt(macrosKcal) }} kcal por dia
          <template v-if="overTarget">
            <TriangleAlert :size="16" aria-hidden="true" /> acima da meta sugerida ({{ fmt(plan.target) }} kcal)
          </template>
        </p>
        <label class="check">
          <input v-model="includeMacros" type="checkbox" />
          <span>Usar também como metas de macros por dia</span>
        </label>

        <details class="how">
          <summary>Como calculamos</summary>
          <ul>
            <li>
              Metabolismo basal: <b>{{ fmt(plan.bmr) }} kcal</b>
              ({{ plan.method === 'katch' ? 'Katch-McArdle, usando sua massa magra' : 'Mifflin-St Jeor, usando peso, altura e idade' }}).
            </li>
            <li>Gasto diário com a sua atividade: <b>{{ fmt(plan.maintenance) }} kcal</b>.</li>
            <li v-if="plan.adjustmentPct !== 0">
              Ajuste do objetivo: <b>{{ plan.adjustmentPct > 0 ? '+' : '' }}{{ plan.adjustmentPct }}%</b>.
            </li>
            <li>
              Proteína por {{ plan.method === 'katch' ? 'kg de massa magra' : 'kg de peso' }}; gordura a partir de 25% das
              calorias; o resto vai para carboidrato.
            </li>
          </ul>
          <small class="muted">
            É uma estimativa de ponto de partida. Compare a média da semana com o seu peso e ajuste se preciso.
          </small>
        </details>
      </template>
      <p v-else class="muted">Preencha idade, peso e altura para ver a sua meta.</p>

      <button type="button" class="primary-btn" :disabled="!plan || bodyFatInvalid || saving" @click="save">
        {{ saving ? 'Salvando…' : saveLabel }}
      </button>
      <button v-if="allowProfileOnly" type="button" class="skip" :disabled="!plan || bodyFatInvalid || saving"
        title="Guarda sexo, idade, peso, altura, atividade e objetivo sem mudar a sua meta" @click="saveProfile">
        Salvar só meu perfil (sem mudar a meta)
      </button>
      <button v-if="showSkip" type="button" class="skip" @click="$emit('skip')">Pular por enquanto</button>
    </div>
  </div>
</template>

<script setup>
import { TriangleAlert } from '@lucide/vue';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { getWeeklyTarget, saveProfileOnly, setWeeklyTarget } from '../services/api';
import {
  ACTIVITY_LEVELS,
  BODY_FAT_REFERENCE,
  GOALS,
  calculatePlan,
  hasValidBodyFat,
  paceOptions,
} from '../utils/tdee';

// Cálculo da meta (objetivo, ritmo, dados do corpo, gordura corporal opcional, macros)
// compartilhado pelo onboarding e pela calculadora: as duas telas usam este componente,
// então o mesmo perfil sempre dá o mesmo resultado.
defineProps({
  saveLabel: { type: String, default: 'Salvar meta' },
  showSkip: { type: Boolean, default: false },
  allowProfileOnly: { type: Boolean, default: false },
});
const emit = defineEmits(['saved', 'skip', 'profile-saved']);

const toast = useToast();
const saving = ref(false);

const form = reactive({
  goal: 'maintain',
  gender: 'female',
  age: null,
  weight: null,
  height: null,
  bodyFat: null,
  pace: 'moderate',
  activity: 1.375,
});
const includeMacros = ref(true);
const macros = reactive({ p: 0, c: 0, f: 0 });

// Campo vazio vira null (o v-model.number devolve "" ao apagar).
const bodyFat = computed(() => (form.bodyFat === null || form.bodyFat === '' ? null : Number(form.bodyFat)));
const bodyFatInvalid = computed(() => bodyFat.value !== null && !hasValidBodyFat(bodyFat.value));
const profile = computed(() => ({ ...form, bodyFat: hasValidBodyFat(bodyFat.value) ? bodyFat.value : null }));
const plan = computed(() => calculatePlan(profile.value));
const paces = computed(() => paceOptions(profile.value));
const bodyFatReference = computed(() => BODY_FAT_REFERENCE[form.gender === 'female' ? 'female' : 'male']);

// Macros: partem da sugestão do plano e podem ser ajustados à mão.
const num = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0);
const macrosKcal = computed(() => Math.round(num(macros.p) * 4 + num(macros.c) * 4 + num(macros.f) * 9));
const overTarget = computed(() => Boolean(plan.value) && macrosKcal.value - plan.value.target > 50);
// Com macros por dia, a meta passa a ser a soma deles (4/4/9 kcal por grama).
const weeklyTarget = computed(() => (plan.value ? (includeMacros.value ? macrosKcal.value : plan.value.target) * 7 : 0));

watch(
  plan,
  (next) => {
    if (next) Object.assign(macros, { p: next.macros.protein_g, c: next.macros.carbs_g, f: next.macros.fat_g });
  },
  { immediate: true },
);

// Mantém o ritmo escolhido dentro do que o perfil permite (ex.: magro só déficit leve).
watch(paces, (options) => {
  if (options.length && !options.some((option) => option.value === form.pace)) {
    form.pace = (options.find((option) => option.value === 'moderate') || options[0]).value;
  }
});

// Recalculando a meta: parte do perfil (e dos macros) salvos.
onMounted(async () => {
  try {
    const saved = await getWeeklyTarget();
    if (!saved.profile) return;
    Object.assign(form, {
      goal: saved.profile.goal,
      pace: saved.profile.pace || form.pace,
      gender: saved.profile.gender,
      age: saved.profile.age,
      weight: saved.profile.weight,
      height: saved.profile.height,
      bodyFat: saved.profile.bodyFatPct ?? null,
      activity: saved.profile.activity,
    });
    await nextTick(); // o plano recalcula e redefine os macros; depois restauramos os salvos
    if (saved.strategy === 'daily_macros') {
      Object.assign(macros, {
        p: Math.round(saved.macros.protein_g / 7),
        c: Math.round(saved.macros.carbs_g / 7),
        f: Math.round(saved.macros.fat_g / 7),
      });
    } else {
      includeMacros.value = false;
    }
  } catch {
    // sem perfil salvo: segue com o formulário em branco
  }
});

const formatter = new Intl.NumberFormat('pt-BR');
const fmt = (value) => formatter.format(value);

function buildSavedProfile() {
  return {
    goal: form.goal,
    ...(paces.value.length && { pace: form.pace }),
    gender: form.gender,
    age: form.age,
    weight: form.weight,
    height: form.height,
    ...(profile.value.bodyFat !== null && { bodyFatPct: profile.value.bodyFat }),
    activity: form.activity,
  };
}

// Guarda só o perfil (sexo, idade, peso, altura, atividade, objetivo); a meta não muda.
async function saveProfile() {
  if (!plan.value || bodyFatInvalid.value || saving.value) return;
  saving.value = true;
  try {
    await saveProfileOnly(buildSavedProfile());
    toast.success('Perfil salvo. A meta continua a mesma.');
    emit('profile-saved');
  } catch (error) {
    toast.error(error?.response?.data?.error?.details?.[0]?.message || error?.response?.data?.error?.message || 'Não foi possível salvar o perfil. Tente de novo.');
  } finally {
    saving.value = false;
  }
}

async function save() {
  if (!plan.value || bodyFatInvalid.value || saving.value) return;
  saving.value = true;
  try {
    const savedProfile = buildSavedProfile();
    await setWeeklyTarget(
      includeMacros.value
        ? {
            strategy: 'daily_macros',
            macros: { protein_g: num(macros.p), carbs_g: num(macros.c), fat_g: num(macros.f) },
            profile: savedProfile,
          }
        : { strategy: 'fixed_kcal', kcal: weeklyTarget.value, profile: savedProfile },
    );
    emit('saved', { weeklyKcal: weeklyTarget.value });
  } catch (error) {
    // O servidor explica o motivo (ex.: meta abaixo do mínimo de segurança, idade abaixo de 18).
    toast.error(error?.response?.data?.error?.details?.[0]?.message || 'Não foi possível salvar a meta. Tente de novo.');
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.planner {
  display: flex;
  flex-direction: column;
  gap: 1rem;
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

/* Número ímpar de opções: a última ocupa a linha toda. */
.option-grid.two > .option:last-child:nth-child(odd) {
  grid-column: span 2;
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

.optional {
  color: var(--color-text-muted);
  font-weight: 400;
}

.bf-field small {
  font-weight: 400;
  line-height: 1.4;
}

.warn {
  color: var(--color-danger, #ef4444);
}

.bf-help,
.how {
  font-size: 0.875rem;
}

.bf-help summary,
.how summary {
  cursor: pointer;
  color: var(--color-primary);
  font-weight: 600;
}

.bf-help ul,
.how ul {
  margin: 0.5rem 0;
  padding-left: 1.1rem;
  display: flex;
  flex-direction: column;
  gap: 0.375rem;
}

.notes {
  margin: 0;
  padding: 0.625rem 0.875rem;
  list-style: none;
  border-left: 3px solid var(--color-warning, #f59e0b);
  background: rgba(245, 158, 11, 0.08);
  border-radius: 6px;
  font-size: 0.875rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.macro-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 0.5rem;
}

.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9rem;
}

.check input {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.macro-row label {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.macro-row small {
  color: var(--color-text-muted);
}

.macro-row input {
  min-height: 44px;
  font-size: 1rem;
  font-weight: 600;
  width: 100%;
}

.macro-total {
  margin: 0;
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.macro-total.over {
  color: var(--color-warning, #f59e0b);
}

.macro-total svg {
  vertical-align: -3px;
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
