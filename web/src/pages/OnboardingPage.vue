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

    <TargetPlanner save-label="Continuar" show-skip @saved="onTargetSaved" @skip="skip" />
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
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { updateOnboarding } from '../services/api';
import { trackEvent } from '../services/analytics';
import { useAuthStore } from '../stores/auth';
import TargetPlanner from '../components/TargetPlanner.vue';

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
const authStore = useAuthStore();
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

// Meta semanal gravada no primeiro passo (usada na explicação do passo seguinte).
const weeklyTarget = ref(0);

function onTargetSaved({ weeklyKcal }) {
  weeklyTarget.value = weeklyKcal;
  if (alreadyOnboarded.value) {
    router.push('/today');
  } else {
    goTo('week');
  }
}

const formatter = new Intl.NumberFormat('pt-BR');
const fmt = (value) => formatter.format(value);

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
</style>
