<template>
  <section class="page onboarding">
    <ol class="progress" aria-label="Etapas">
      <li v-for="(name, index) in STEPS" :key="name" :class="{ active: index <= stepIndex }"
        :aria-current="index === stepIndex ? 'step' : undefined"></li>
    </ol>

    <!-- 1. Meta -->
    <template v-if="step === 'goal'">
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

        <div class="macro-row" aria-label="Macros sugeridos por dia">
          <div><small>Proteína</small><strong>{{ plan.macros.protein_g }} g</strong></div>
          <div><small>Carboidrato</small><strong>{{ plan.macros.carbs_g }} g</strong></div>
          <div><small>Gordura</small><strong>{{ plan.macros.fat_g }} g</strong></div>
        </div>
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
        {{ saving ? 'Salvando…' : 'Continuar' }}
      </button>
      <button type="button" class="skip" @click="skip">Pular por enquanto</button>
    </div>
    </template>

    <!-- 2. Como a semana funciona -->
    <template v-else-if="step === 'week'">
      <header class="intro">
        <p class="eyebrow">Como funciona</p>
        <h1>Sua semana, não cada dia</h1>
      </header>
      <div class="card tour">
        <div class="mini-week" aria-hidden="true">
          <div v-for="day in MINI_WEEK" :key="day.label" class="mini-day">
            <span class="mini-bar" :class="{ over: day.over }" :style="{ height: `${day.height}%` }"></span>
            <small>{{ day.label }}</small>
          </div>
        </div>
        <ul class="points">
          <li>
            <Target :size="20" aria-hidden="true" />
            <span>Sua meta é <b>{{ fmt(weeklyTarget || 0) }} kcal por semana</b>. Em "Restam", você vê quanto ainda cabe.</span>
          </li>
          <li>
            <Scale :size="20" aria-hidden="true" />
            <span>Comeu mais num dia? Os <b>próximos dias se ajustam</b> (até 25% da meta base), sem culpa.</span>
          </li>
          <li>
            <CalendarDays :size="20" aria-hidden="true" />
            <span>Dia sem registro conta como <b>dia na meta</b>, então não precisa registrar tudo para o saldo fazer sentido.</span>
          </li>
        </ul>
        <button type="button" class="primary-btn" @click="goTo('record')">Continuar</button>
        <button type="button" class="skip" @click="skip">Pular</button>
      </div>
    </template>

    <!-- 3. Como registrar -->
    <template v-else-if="step === 'record'">
      <header class="intro">
        <p class="eyebrow">Como registrar</p>
        <h1>Registrar leva segundos</h1>
      </header>
      <div class="card tour">
        <ul class="points">
          <li>
            <Search :size="20" aria-hidden="true" />
            <span><b>Buscar:</b> digite "arroz", "frango" ou o nome do produto. A base tem milhares de alimentos brasileiros.</span>
          </li>
          <li>
            <ScanBarcode :size="20" aria-hidden="true" />
            <span><b>Código de barras:</b> aponte a câmera para a embalagem e o produto aparece pronto.</span>
          </li>
          <li>
            <Camera :size="20" aria-hidden="true" />
            <span><b>Foto do rótulo:</b> se o produto não existir, fotografe a tabela nutricional e confira os valores.</span>
          </li>
          <li>
            <Utensils :size="20" aria-hidden="true" />
            <span><b>Sem balança:</b> conte em colheres, fatias e unidades. O app converte para gramas.</span>
          </li>
        </ul>
        <button type="button" class="primary-btn" @click="goTo('first')">Continuar</button>
        <button type="button" class="skip" @click="skip">Pular</button>
      </div>
    </template>

    <!-- 4. Primeira refeição -->
    <template v-else>
      <header class="intro">
        <p class="eyebrow">Tudo pronto</p>
        <h1>Registre sua primeira refeição</h1>
        <p class="muted">Pode ser qualquer coisa que você comeu hoje. Dá para editar depois.</p>
      </header>
      <div class="card tour">
        <button type="button" class="primary-btn" :disabled="finishing" @click="finish(true)">Adicionar alimento</button>
        <button type="button" class="skip" :disabled="finishing" @click="finish(false)">Explorar sozinho</button>
      </div>
    </template>
  </section>
</template>

<script setup>
import { CalendarDays, Camera, ScanBarcode, Scale, Search, Target, Utensils } from '@lucide/vue';
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useToast } from 'vue-toastification';
import { getWeeklyTarget, setWeeklyTarget, updateOnboarding } from '../services/api';
import { trackEvent } from '../services/analytics';
import { useAuthStore } from '../stores/auth';
import {
  ACTIVITY_LEVELS,
  BODY_FAT_REFERENCE,
  GOALS,
  calculatePlan,
  hasValidBodyFat,
  paceOptions,
} from '../utils/tdee';

const STEPS = ['goal', 'week', 'record', 'first'];
// Ilustração da explicação: uma semana em que um dia passa da meta e os seguintes se ajustam.
const MINI_WEEK = [
  { label: 'S', height: 60, over: false },
  { label: 'T', height: 100, over: true },
  { label: 'Q', height: 48, over: false },
  { label: 'Q', height: 52, over: false },
  { label: 'S', height: 50, over: false },
  { label: 'S', height: 55, over: false },
  { label: 'D', height: 55, over: false },
];

const router = useRouter();
const toast = useToast();
const authStore = useAuthStore();
const saving = ref(false);
const finishing = ref(false);
const step = ref('goal');
const stepIndex = computed(() => STEPS.indexOf(step.value));

// Quem já passou pelo fluxo (ou pulou) e volta só para recalcular a meta não
// precisa rever a explicação.
const alreadyOnboarded = computed(() => Boolean(authStore.user?.onboarding?.done));

function goTo(next) {
  step.value = next;
}

watch(step, (name) => trackEvent('onboarding_step', { step: name }));
onMounted(() => trackEvent('onboarding_step', { step: step.value }));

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

// Campo vazio vira null (o v-model.number devolve "" ao apagar).
const bodyFat = computed(() => (form.bodyFat === null || form.bodyFat === '' ? null : Number(form.bodyFat)));
const bodyFatInvalid = computed(() => bodyFat.value !== null && !hasValidBodyFat(bodyFat.value));
const profile = computed(() => ({ ...form, bodyFat: hasValidBodyFat(bodyFat.value) ? bodyFat.value : null }));
const plan = computed(() => calculatePlan(profile.value));
// Com macros por dia, a meta passa a ser a soma deles (4/4/9 kcal por grama).
const weeklyTarget = computed(() => {
  if (!plan.value) return 0;
  const { protein_g, carbs_g, fat_g } = plan.value.macros;
  const daily = includeMacros.value ? protein_g * 4 + carbs_g * 4 + fat_g * 9 : plan.value.target;
  return daily * 7;
});
const paces = computed(() => paceOptions(profile.value));
const bodyFatReference = computed(() => BODY_FAT_REFERENCE[form.gender === 'female' ? 'female' : 'male']);

// Mantém o ritmo escolhido dentro do que o perfil permite (ex.: magro só déficit leve).
watch(paces, (options) => {
  if (options.length && !options.some((option) => option.value === form.pace)) {
    form.pace = (options.find((option) => option.value === 'moderate') || options[0]).value;
  }
});

// Recalculando a meta: parte do perfil salvo.
onMounted(async () => {
  try {
    const saved = (await getWeeklyTarget()).profile;
    if (saved) {
      Object.assign(form, {
        goal: saved.goal,
        pace: saved.pace || form.pace,
        gender: saved.gender,
        age: saved.age,
        weight: saved.weight,
        height: saved.height,
        bodyFat: saved.bodyFatPct ?? null,
        activity: saved.activity,
      });
    }
  } catch {
    // sem perfil salvo: segue com o formulário em branco
  }
});

const formatter = new Intl.NumberFormat('pt-BR');
const fmt = (value) => formatter.format(value);

async function save() {
  if (!plan.value || bodyFatInvalid.value || saving.value) return;
  saving.value = true;
  try {
    const savedProfile = {
      goal: form.goal,
      ...(paces.value.length && { pace: form.pace }),
      gender: form.gender,
      age: form.age,
      weight: form.weight,
      height: form.height,
      ...(profile.value.bodyFat !== null && { bodyFatPct: profile.value.bodyFat }),
      activity: form.activity,
    };
    await setWeeklyTarget(
      includeMacros.value
        ? { strategy: 'daily_macros', macros: plan.value.macros, profile: savedProfile }
        : { strategy: 'fixed_kcal', kcal: weeklyTarget.value, profile: savedProfile },
    );
    if (alreadyOnboarded.value) {
      router.push('/today');
    } else {
      goTo('week');
    }
  } catch (error) {
    toast.error('Não foi possível salvar a meta. Tente de novo.');
  } finally {
    saving.value = false;
  }
}

function markDone(action) {
  if (authStore.user) {
    authStore.user.onboarding = { ...authStore.user.onboarding, done: true };
  }
  return updateOnboarding(action, step.value).catch(() => {});
}

async function skip() {
  await markDone('skip');
  router.push('/today');
}

async function finish(addFood) {
  finishing.value = true;
  await markDone('complete');
  router.push(addFood ? '/today?add=1' : '/today');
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

.progress {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  gap: 0.375rem;
}

.progress li {
  flex: 1;
  height: 4px;
  border-radius: 999px;
  background: var(--color-border);
}

.progress li.active {
  background: var(--color-primary);
}

.tour {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.points {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.points li {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  line-height: 1.45;
}

.points svg {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--color-primary);
}

.mini-week {
  display: flex;
  align-items: flex-end;
  gap: 0.5rem;
  height: 110px;
  padding: 0.25rem 0.25rem 0;
}

.mini-day {
  flex: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 0.25rem;
}

.mini-bar {
  width: 100%;
  border-radius: 6px 6px 2px 2px;
  background: var(--color-primary);
  opacity: 0.85;
}

.mini-bar.over {
  background: var(--color-warning, #f59e0b);
}

.mini-day small {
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

.macro-row div {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.625rem 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md, 12px);
}

.macro-row small {
  color: var(--color-text-muted);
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
</style>
