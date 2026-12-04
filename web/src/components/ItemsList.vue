<template>
  <section class="items-list-panel">
    <h2>Itens do dia</h2>
    <div v-if="!items.length" class="empty-state">
      <p>Nenhum item hoje.</p>
      <p class="muted">Adicione algo para comecar.</p>
    </div>
    <div v-else class="meal-groups">
      <div v-for="mealKey in mealOrder" :key="mealKey">
        <div v-if="groupedItems[mealKey].length > 0" class="meal-group">
          <div class="meal-header">
            <div class="meal-title">
              <h3>{{ mealLabels[mealKey] }}</h3>
              <span class="meal-count">{{ groupedItems[mealKey].length }} item<span v-if="groupedItems[mealKey].length > 1">s</span></span>
            </div>
            <div class="meal-totals">
              <span class="macro-chip kcal">
                <strong>{{ mealTotals[mealKey].kcal.toFixed(0) }}</strong>
                <small>kcal</small>
              </span>
              <span class="macro-chip">
                <strong>{{ mealTotals[mealKey].protein_g.toFixed(0) }}g</strong>
                <small>Prot</small>
              </span>
              <span class="macro-chip">
                <strong>{{ mealTotals[mealKey].carbs_g.toFixed(0) }}g</strong>
                <small>Carb</small>
              </span>
              <span class="macro-chip">
                <strong>{{ mealTotals[mealKey].fat_g.toFixed(0) }}g</strong>
                <small>Gord</small>
              </span>
            </div>
          </div>

          <ul class="items-list">
            <li v-for="item in groupedItems[mealKey]" :key="item.originalIndex" class="food-card">
              <div v-if="editingIndex !== item.originalIndex" class="food-card-body">
                <div class="item-info">
                  <p class="item-title">{{ item.label }}</p>
                  <p class="muted item-qty">
                    {{ item.qty }} {{ item.unit }}
                  </p>
                </div>

                <div class="item-meta">
                  <div class="macro-badges">
                    <span class="macro-chip kcal">
                      <strong>{{ item.kcal.toFixed(0) }}</strong>
                      <small>kcal</small>
                    </span>
                    <span class="macro-chip">
                      <strong>{{ item.protein_g.toFixed(0) }}g</strong>
                      <small>P</small>
                    </span>
                    <span class="macro-chip">
                      <strong>{{ item.carbs_g.toFixed(0) }}g</strong>
                      <small>C</small>
                    </span>
                    <span class="macro-chip">
                      <strong>{{ item.fat_g.toFixed(0) }}g</strong>
                      <small>G</small>
                    </span>
                  </div>

                  <div class="item-actions">
                    <button class="btn-icon" title="Editar" aria-label="Editar item"
                      @click="startEdit(item, item.originalIndex)">✎</button>
                    <button class="btn-icon" title="Duplicar" aria-label="Duplicar item"
                      @click="$emit('duplicate', item)">⧉</button>
                    <button class="btn-icon danger" title="Remover" aria-label="Remover item"
                      @click="$emit('remove', item.originalIndex)">✕</button>
                  </div>
                </div>
              </div>

              <!-- Edit Form -->
              <div v-else class="edit-form">
                <label class="field" style="margin-bottom: 0.5rem;">
                  Descricao
                  <input v-model="editForm.label" type="text" />
                </label>

                <div class="grid-2" style="grid-template-columns: 1fr 1fr; margin-bottom: 0.5rem;">
                  <label class="field">
                    Qtd
                    <input v-model.number="editForm.qty" type="number" min="0" step="0.1" @input="onQtyChange" />
                  </label>
                  <label class="field">
                    Un
                    <input v-model="editForm.unit" type="text" />
                  </label>
                </div>

                <label class="field" style="margin-bottom: 0.5rem;">
                  Refeição
                  <select v-model="editForm.meal" class="input-select">
                    <option v-for="(label, key) in mealLabels" :key="key" :value="key">{{ label }}</option>
                  </select>
                </label>

                <div class="grid-4-mini" style="margin-bottom: 1rem;">
                  <label class="field">
                    Kcal
                    <input v-model.number="editForm.macros.kcal" type="number" min="0" step="0.1" />
                  </label>
                  <label class="field">
                    P (g)
                    <input v-model.number="editForm.macros.protein_g" type="number" min="0" step="0.1" />
                  </label>
                  <label class="field">
                    C (g)
                    <input v-model.number="editForm.macros.carbs_g" type="number" min="0" step="0.1" />
                  </label>
                  <label class="field">
                    G (g)
                    <input v-model.number="editForm.macros.fat_g" type="number" min="0" step="0.1" />
                  </label>
                </div>

                <div class="edit-actions">
                  <button class="btn ghost small" type="button" @click="cancelEdit">Cancelar</button>
                  <button class="btn small" type="button" @click="saveEdit(item.originalIndex)">Salvar</button>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { ref, computed } from 'vue';

const props = defineProps({
  items: {
    type: Array,
    default: () => [],
  },
});

const emit = defineEmits(['remove', 'update', 'duplicate']);

const mealOrder = ['breakfast', 'lunch', 'snack', 'dinner', 'supper', 'other'];
const mealLabels = {
  breakfast: '☕ Café da Manhã',
  lunch: '🍽️ Almoço',
  snack: '🍎 Lanche',
  dinner: '🍲 Jantar',
  supper: '🌙 Ceia',
  other: '🤔 Outros'
};

const groupedItems = computed(() => {
  const groups = {
    breakfast: [],
    lunch: [],
    snack: [],
    dinner: [],
    supper: [],
    other: []
  };
  props.items.forEach((item, index) => {
    const meal = item.meal || 'other';
    const target = groups[meal] || groups.other;
    target.push({ ...item, originalIndex: index });
  });
  return groups;
});

const mealTotals = computed(() => {
  const totals = {};
  mealOrder.forEach((meal) => {
    totals[meal] = getGroupTotals(groupedItems.value[meal]);
  });
  return totals;
});

function getGroupTotals(groupItems) {
  return groupItems.reduce((acc, item) => ({
    kcal: acc.kcal + item.kcal,
    protein_g: acc.protein_g + item.protein_g,
    carbs_g: acc.carbs_g + item.carbs_g,
    fat_g: acc.fat_g + item.fat_g,
  }), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
}

const editingIndex = ref(null);
const editForm = ref({
  label: '',
  qty: 1,
  unit: '',
  meal: 'other',
  macros: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
});

const baseRatios = ref({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });

function startEdit(item, index) {
  editingIndex.value = index;
  editForm.value = {
    label: item.label,
    qty: item.qty,
    unit: item.unit,
    meal: item.meal || 'other',
    macros: {
      kcal: item.kcal,
      protein_g: item.protein_g,
      carbs_g: item.carbs_g,
      fat_g: item.fat_g,
    },
  };

  const q = item.qty || 1;
  baseRatios.value = {
    kcal: item.kcal / q,
    protein_g: item.protein_g / q,
    carbs_g: item.carbs_g / q,
    fat_g: item.fat_g / q,
  };
}

function onQtyChange() {
  const newQty = editForm.value.qty;
  if (typeof newQty !== 'number') return;

  editForm.value.macros.kcal = Number((baseRatios.value.kcal * newQty).toFixed(1));
  editForm.value.macros.protein_g = Number((baseRatios.value.protein_g * newQty).toFixed(1));
  editForm.value.macros.carbs_g = Number((baseRatios.value.carbs_g * newQty).toFixed(1));
  editForm.value.macros.fat_g = Number((baseRatios.value.fat_g * newQty).toFixed(1));
}

function cancelEdit() {
  editingIndex.value = null;
}

function saveEdit(index) {
  emit('update', index, editForm.value);
  editingIndex.value = null;
}
</script>

<style scoped>
.items-list-panel > h2 {
  margin: 0 0 1.125rem;
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.meal-group {
  margin-bottom: 1.5rem;
}

.meal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 0.625rem;
  margin-bottom: 0.25rem;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.meal-header h3 {
  margin: 0;
  color: var(--color-text-main);
  font-size: 0.95rem;
  font-weight: 600;
}

.meal-title {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

.meal-count {
  color: var(--color-text-muted);
  font-size: 0.75rem;
}

.meal-totals {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  color: var(--color-text-muted);
}

.macro-chip {
  display: inline-flex;
  align-items: baseline;
  gap: 0.2rem;
  padding: 0.25rem 0;
  color: var(--color-text-muted);
  font-size: 0.75rem;
  white-space: nowrap;
}

.macro-chip small {
  color: var(--color-text-muted);
  font-size: inherit;
}

.macro-chip strong {
  color: var(--color-text-main);
  font-weight: 600;
}

.macro-chip.kcal strong {
  color: var(--color-primary-dark);
}

:global(.dark-mode) .macro-chip.kcal strong {
  color: #a7f3d0;
}

.items-list {
  list-style: none;
  padding: 0;
  margin: 0;
}

.food-card {
  padding: 1rem 1.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-card);
}

.food-card-body {
  display: flex;
  gap: 1rem;
  justify-content: space-between;
  align-items: flex-start;
  width: 100%;
}

.item-info {
  flex: 1;
  min-width: 0;
}

.item-title {
  margin: 0;
  color: var(--color-text-main);
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.4;
}

.item-qty {
  margin: 0.125rem 0 0;
  font-size: 0.8125rem;
}

.item-meta {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.macro-badges {
  display: flex;
  align-items: center;
  gap: 0.25rem 0.75rem;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.item-actions {
  display: inline-flex;
  gap: 0.125rem;
}

.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  min-height: 36px;
  padding: 0.375rem;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 1rem;
  cursor: pointer;
}

.btn-icon:hover,
.btn-icon:focus-visible {
  background: var(--color-bg-card);
  color: var(--color-text-main);
}

.btn-icon.danger:hover,
.btn-icon.danger:focus-visible {
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

.edit-form {
  background: var(--color-bg-body);
  padding: 1rem;
  border-radius: 8px;
}

.grid-4-mini {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 0.5rem;
}

.input-select {
  width: 100%;
  padding: 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-bg-card);
  color: var(--color-text-main);
}

.edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
}

@media (max-width: 960px) {
  .food-card-body {
    flex-direction: column;
  }

  .item-meta {
    width: 100%;
    justify-content: space-between;
    align-items: center;
  }

  .item-actions {
    order: 2;
  }

  .macro-badges {
    flex: 1;
    justify-content: flex-start;
  }
}

@media (max-width: 640px) {
  .items-list-panel > h2 {
    margin-bottom: 0.75rem;
    font-size: 1rem;
  }

  .meal-group {
    margin-bottom: 1rem;
  }

  .meal-header {
    gap: 0.625rem;
    margin-bottom: 0.75rem;
  }

  .meal-header h3 {
    font-size: 1rem;
  }

  .meal-totals {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .meal-totals .macro-chip,
  .macro-badges .macro-chip {
    min-width: 0;
    padding: 0.3rem 0.25rem;
    gap: 0.125rem;
    font-size: 0.7rem;
  }

  .meal-totals .macro-chip small,
  .macro-badges .macro-chip small {
    font-size: 0.65rem;
  }


  .food-card {
    padding: 0.875rem 1rem;
  }

  .food-card-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.5rem;
  }

  .item-info {
    grid-column: 1;
    grid-row: 1;
  }

  .item-title {
    font-size: 0.95rem;
  }

  .item-meta {
    display: contents;
  }

  .macro-badges {
    display: grid;
    grid-column: 1 / -1;
    grid-row: 2;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0.35rem;
  }

  .item-actions {
    grid-column: 2;
    grid-row: 1;
    gap: 0.25rem;
    order: initial;
  }

  .btn-icon {
    min-width: 36px;
    min-height: 36px;
    font-size: 0.875rem;
  }

  .grid-4-mini {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .edit-actions {
    justify-content: stretch;
  }

  .edit-actions .btn {
    flex: 1;
  }
}
</style>
