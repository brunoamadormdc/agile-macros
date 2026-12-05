<template>
  <section class="page admin">
    <div class="admin-head">
      <h2 class="page-title">Painel administrativo</h2>
      <div class="admin-controls">
        <div class="tabs" role="group" aria-label="Período">
          <button
            v-for="option in periods"
            :key="option"
            type="button"
            :class="['tab', { active: days === option }]"
            @click="days = option"
          >
            {{ option }} dias
          </button>
        </div>
        <label class="check">
          <input v-model="includeAdmins" type="checkbox" />
          Incluir contas admin
        </label>
        <button class="btn ghost small" type="button" :disabled="loading" @click="load">
          Atualizar
        </button>
      </div>
    </div>

    <div v-if="loading && !data" class="loading">Carregando...</div>
    <div v-else-if="error" class="error">{{ error }}</div>

    <div v-else-if="data" class="stack">
      <p v-if="trackingNotice" class="notice">{{ trackingNotice }}</p>

      <div class="kpis">
        <div v-for="kpi in kpiCards" :key="kpi.label" class="card kpi">
          <span class="kpi-value">{{ kpi.value }}</span>
          <span class="kpi-label">{{ kpi.label }}</span>
          <span v-if="kpi.hint" class="kpi-hint">{{ kpi.hint }}</span>
        </div>
      </div>

      <section class="card">
        <h3>Funil de aquisição ({{ data.days }} dias)</h3>
        <ul class="funnel">
          <li v-for="step in funnelSteps" :key="step.label">
            <div class="funnel-row">
              <span>{{ step.label }}</span>
              <strong>{{ step.value }}</strong>
              <span class="muted">{{ step.rate }}</span>
            </div>
            <div class="bar-track"><div class="bar-fill" :style="{ width: step.width }"></div></div>
          </li>
        </ul>
      </section>

      <section class="card">
        <h3>Retenção dos cadastros do período</h3>
        <div class="retention">
          <div>
            <strong>{{ retentionText(data.retention.d1) }}</strong>
            <span class="muted">voltaram depois de 1 dia</span>
          </div>
          <div>
            <strong>{{ retentionText(data.retention.d7) }}</strong>
            <span class="muted">voltaram depois de 7 dias</span>
          </div>
        </div>
      </section>

      <section class="card">
        <h3>Por dia</h3>
        <div v-for="series in charts" :key="series.key" class="chart">
          <div class="chart-title">
            <span>{{ series.label }}</span>
            <span class="muted">total {{ series.total }}</span>
          </div>
          <div class="chart-bars">
            <div
              v-for="point in series.points"
              :key="point.date"
              class="chart-bar"
              :style="{ height: point.height }"
              :title="`${point.date}: ${point.value}`"
            ></div>
          </div>
        </div>
        <div class="chart-axis muted">
          <span>{{ data.daily[0]?.date }}</span>
          <span>{{ data.daily[data.daily.length - 1]?.date }}</span>
        </div>
      </section>

      <div class="panels">
        <section class="card">
          <h3>Origem dos visitantes</h3>
          <p v-if="!data.sources.length" class="muted">Sem visitas registradas.</p>
          <table v-else class="table">
            <tbody>
              <tr v-for="row in data.sources" :key="row.source">
                <td>{{ row.source }}</td>
                <td class="num">{{ row.visitors }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <h3>Páginas mais vistas no app</h3>
          <p v-if="!data.topPages.length" class="muted">Sem visualizações registradas.</p>
          <table v-else class="table">
            <thead>
              <tr><th>Página</th><th class="num">Views</th><th class="num">Visitantes</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in data.topPages" :key="row.path">
                <td>{{ row.path }}</td>
                <td class="num">{{ row.views }}</td>
                <td class="num">{{ row.visitors }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <h3>Itens registrados (histórico)</h3>
          <table class="table">
            <tbody>
              <tr v-for="(n, key) in data.itemSources" :key="key">
                <td>{{ sourceLabels[key] || key }}</td>
                <td class="num">{{ n }}</td>
              </tr>
            </tbody>
          </table>
          <h3 class="subtitle">Por refeição</h3>
          <table class="table">
            <tbody>
              <tr v-for="(n, key) in data.meals" :key="key">
                <td>{{ mealLabels[key] || key }}</td>
                <td class="num">{{ n }}</td>
              </tr>
            </tbody>
          </table>
        </section>

        <section class="card">
          <h3>Ações no período</h3>
          <table class="table">
            <tbody>
              <tr><td>Logins</td><td class="num">{{ data.actions.login || 0 }}</td></tr>
              <tr><td>Itens adicionados</td><td class="num">{{ data.actions.item_added || 0 }}</td></tr>
              <tr><td>Metas salvas</td><td class="num">{{ data.actions.target_set || 0 }}</td></tr>
              <tr><td>Pesos registrados</td><td class="num">{{ data.actions.weight_logged || 0 }}</td></tr>
            </tbody>
          </table>
        </section>
      </div>

      <section class="card">
        <h3>Alimentos propostos pela IA (MCP)</h3>
        <p class="muted small">
          Entram na base com selo assim que passam na checagem de macros. Aprove para remover o selo ou rejeite para tirar da busca.
        </p>
        <div class="cand-tabs">
          <button v-for="tab in candidateTabs" :key="tab.id" type="button" class="btn ghost small" :class="{ active: candidateStatus === tab.id }" @click="candidateStatus = tab.id">
            {{ tab.label }} ({{ candidates.counts[tab.id] || 0 }})
          </button>
        </div>
        <p v-if="!candidates.foods.length" class="muted">Nada nesta lista.</p>
        <div v-else class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Alimento</th><th class="num">kcal</th><th class="num">P</th><th class="num">C</th><th class="num">G</th><th>Medidas</th><th>Origem</th><th class="num">Usos</th><th></th></tr>
            </thead>
            <tbody>
              <tr v-for="food in candidates.foods" :key="food.id">
                <td>{{ food.name }}<span v-if="food.brand" class="muted"> · {{ food.brand }}</span> <small class="muted">/100 {{ food.unit }}</small></td>
                <td class="num">{{ food.kcal }}</td>
                <td class="num">{{ food.protein_g }}</td>
                <td class="num">{{ food.carbs_g }}</td>
                <td class="num">{{ food.fat_g }}</td>
                <td>{{ food.measures.map((m) => `${m.label} ${m.amount} g`).join(", ") }}</td>
                <td>{{ food.basis || "-" }}</td>
                <td class="num">{{ food.uses }}</td>
                <td class="actions">
                  <button v-if="food.review !== 'approved'" type="button" class="btn small" @click="decide(food, 'approve')">Aprovar</button>
                  <button v-if="food.review !== 'rejected'" type="button" class="btn ghost small" @click="decide(food, 'reject')">Rejeitar</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h3>Buscas sem resultado no MCP ({{ days }} dias)</h3>
        <p v-if="!missing.length" class="muted">Nenhuma busca sem resultado no período.</p>
        <div v-else class="table-wrap">
          <table class="table">
            <thead><tr><th>Termo buscado</th><th class="num">Buscas</th><th class="num">Pessoas</th><th>Última</th></tr></thead>
            <tbody>
              <tr v-for="row in missing" :key="row.query">
                <td>{{ row.query }}</td>
                <td class="num">{{ row.searches }}</td>
                <td class="num">{{ row.users }}</td>
                <td>{{ formatDate(row.last) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <h3>Usuários (100 mais recentes)</h3>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>E-mail</th><th>Plano</th><th>Cadastro</th>
                <th class="num">Dias</th><th class="num">Itens</th><th>Última atividade</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="user in data.users" :key="user.email">
                <td>
                  {{ user.email }}
                  <span v-if="user.isAdmin" class="tag">admin</span>
                </td>
                <td>{{ user.plan }}</td>
                <td>{{ formatDate(user.createdAt) }}</td>
                <td class="num">{{ user.diaryDays }}</td>
                <td class="num">{{ user.items }}</td>
                <td>{{ user.lastActivity ? formatDate(user.lastActivity) : "-" }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from "vue";
import api from "../services/api";

const days = ref(30);
const periods = [7, 30, 90];
const includeAdmins = ref(false);
const data = ref(null);
const loading = ref(false);
const error = ref("");

const sourceLabels = { manual: "Manual", preset: "Preset", catalog: "Catálogo", ai: "IA (legado)" };
const mealLabels = {
  breakfast: "Café da manhã",
  lunch: "Almoço",
  snack: "Lanche",
  dinner: "Jantar",
  supper: "Ceia",
  other: "Outro",
};

const candidateTabs = [
  { id: "pending", label: "Pendentes" },
  { id: "approved", label: "Aprovados" },
  { id: "rejected", label: "Rejeitados" },
];
const candidateStatus = ref("pending");
const candidates = ref({ counts: {}, foods: [] });
const missing = ref([]);

async function loadCandidates() {
  try {
    const res = await api.get("/api/admin/food-candidates", { params: { status: candidateStatus.value } });
    candidates.value = res.data;
  } catch {
    // seção opcional: o painel segue sem ela
  }
}

async function decide(food, action) {
  await api.post(`/api/admin/food-candidates/${food.id}`, { action });
  await loadCandidates();
}

async function load() {
  loading.value = true;
  error.value = "";
  try {
    const res = await api.get("/api/admin/overview", {
      params: { days: days.value, excludeAdmins: !includeAdmins.value },
    });
    data.value = res.data;
    api.get("/api/admin/missing-foods", { params: { days: days.value } }).then((r) => { missing.value = r.data.queries; }).catch(() => {});
    loadCandidates();
  } catch (err) {
    error.value = err?.response?.data?.error?.message || "Erro ao carregar o painel";
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch([days, includeAdmins], load);
watch(candidateStatus, loadCandidates);

const dateFormatter = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" });
function formatDate(value) {
  return dateFormatter.format(new Date(value));
}

function percent(part, total) {
  return total > 0 ? `${Math.round((part / total) * 100)}%` : "-";
}

function retentionText({ eligible, returned }) {
  return eligible > 0 ? `${returned}/${eligible} (${percent(returned, eligible)})` : "—";
}

const kpiCards = computed(() => {
  const k = data.value.kpis;
  return [
    { label: "Usuários", value: k.totalUsers, hint: `${k.paidUsers} pagantes` },
    { label: "Novos", value: k.signupsInWindow, hint: `em ${data.value.days} dias` },
    { label: "Ativados", value: k.activatedUsers, hint: `de ${k.totalUsers} com o 1º registro` },
    { label: "Ativos 24 h", value: k.active1d, hint: "usaram o app hoje" },
    { label: "Ativos 7 d", value: k.active7d, hint: "na última semana" },
    { label: "Ativos 30 d", value: k.active30d, hint: "no último mês" },
  ];
});

const funnelSteps = computed(() => {
  const f = data.value.funnel;
  const o = f.onboarding || {};
  const max = Math.max(f.visitors, f.ctaClicks, f.registerViews, f.signups, f.activated, 1);
  const step = (label, value, previous) => ({
    label,
    value,
    rate: previous == null ? "" : percent(value, previous),
    width: `${(value / max) * 100}%`,
  });
  return [
    step("Visitaram a landing", f.visitors, null),
    step("Clicaram em um CTA", f.ctaClicks, f.visitors),
    step("Abriram o cadastro", f.registerViews, f.ctaClicks),
    step("Criaram conta", f.signups, f.registerViews),
    step("Viram a meta (onboarding)", o.goal || 0, f.signups),
    step("Viram \"Sua semana\"", o.week || 0, o.goal || 0),
    step("Viram \"Como registrar\"", o.record || 0, o.week || 0),
    step("Chegaram à 1ª refeição", o.first || 0, o.record || 0),
    step("Registraram o 1º item", f.activated, f.signups),
  ];
});

const charts = computed(() => {
  const defs = [
    ["landingVisitors", "Visitantes da landing"],
    ["signups", "Cadastros"],
    ["activeUsers", "Usuários ativos (eventos)"],
    ["itemsAdded", "Itens adicionados"],
  ];
  return defs.map(([key, label]) => {
    const values = data.value.daily.map((d) => d[key]);
    const max = Math.max(...values, 1);
    return {
      key,
      label,
      total: values.reduce((a, b) => a + b, 0),
      points: data.value.daily.map((d) => ({
        date: d.date,
        value: d[key],
        height: `${Math.max((d[key] / max) * 100, d[key] > 0 ? 6 : 2)}%`,
      })),
    };
  });
});

const trackingNotice = computed(() => {
  const since = data.value.trackingSince;
  if (!since) {
    return "Nenhum evento coletado ainda: visitas, páginas e atividade aparecem a partir do deploy do analytics.";
  }
  return `Eventos (visitas, páginas, atividade) coletados desde ${formatDate(since)}. Usuários, cadastros e itens vêm do banco e cobrem todo o histórico.`;
});
</script>

<style scoped>
.admin-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  margin-bottom: 1.25rem;
}

.admin-head .page-title {
  margin: 0;
}

.admin-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem 1rem;
}

.admin-controls .tab {
  padding: 0.4rem 0.8rem;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  font-size: 0.85rem;
  color: var(--color-text-muted);
  cursor: pointer;
}

.check input {
  width: auto;
  margin: 0;
  accent-color: var(--color-primary);
}

.notice {
  margin: 0;
  padding: 0.5rem 0.9rem;
  border-left: 3px solid var(--color-warning);
  border-radius: var(--radius-sm);
  background: var(--color-bg-card);
  color: var(--color-text-muted);
  font-size: 0.8rem;
  line-height: 1.4;
}

.kpis {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 0.75rem;
}

@media (max-width: 900px) {
  .kpis {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 520px) {
  .kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.kpi {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 1rem;
}

.kpi-label {
  order: -1;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.kpi-value {
  font-size: 1.85rem;
  font-weight: 700;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.kpi-hint {
  min-height: 1em;
  font-size: 0.75rem;
  color: var(--color-text-light);
}

.funnel {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.funnel-row {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
  font-size: 0.9rem;
}

.funnel-row span:first-child {
  flex: 1;
}

.bar-track {
  height: 8px;
  margin-top: 0.3rem;
  border-radius: var(--radius-full);
  background: var(--color-border);
  overflow: hidden;
}

.bar-fill {
  height: 100%;
  background: var(--color-primary);
}

.retention {
  display: flex;
  flex-wrap: wrap;
  gap: 2rem;
}

.retention div {
  display: flex;
  flex-direction: column;
}

.retention strong {
  font-size: 1.25rem;
}

.chart {
  margin-bottom: 1rem;
}

.chart-title {
  display: flex;
  justify-content: space-between;
  font-size: 0.85rem;
  margin-bottom: 0.25rem;
}

.chart-bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 56px;
}

.chart-bar {
  flex: 1;
  min-width: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--color-primary);
}

.chart-axis {
  display: flex;
  justify-content: space-between;
  font-size: 0.75rem;
}

.panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
  gap: 1.5rem;
  align-items: start;
}

.panels .table th,
.panels .table td {
  white-space: normal;
}

.subtitle {
  margin-top: 1rem;
}

.table-wrap {
  overflow-x: auto;
}

.table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
}

.table th,
.table td {
  padding: 0.4rem 0.5rem;
  text-align: left;
  border-bottom: 1px solid var(--color-border);
  white-space: nowrap;
}

.table .num {
  text-align: right;
}

.tag {
  margin-left: 0.35rem;
  padding: 0.05rem 0.4rem;
  border-radius: var(--radius-full);
  background: var(--color-primary-light);
  font-size: 0.7rem;
}

.cand-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin: 0.75rem 0;
}

.cand-tabs .btn {
  width: auto;
  min-height: 0;
}

.cand-tabs .btn.active {
  border-color: var(--color-primary);
  background: var(--color-primary-light);
}

td.actions {
  display: flex;
  gap: 0.375rem;
  white-space: nowrap;
}
</style>
