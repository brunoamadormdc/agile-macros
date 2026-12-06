<template>
  <section class="items-list-panel">
    <div class="meal-groups">
      <div v-for="mealKey in visibleMeals" :key="mealKey" class="meal-group"
        :class="{ 'is-empty': !groupedItems[mealKey].length }">
        <div class="meal-header">
          <div class="meal-title">
            <component :is="mealIcons[mealKey]" class="meal-icon" :size="18" aria-hidden="true" />
            <h3>{{ mealLabels[mealKey] }}</h3>
            <span v-if="groupedItems[mealKey].length" class="meal-count">{{ groupedItems[mealKey].length }}
              {{ groupedItems[mealKey].length > 1 ? 'itens' : 'item' }}</span>
          </div>
          <div class="meal-header-right">
            <div v-if="groupedItems[mealKey].length" class="meal-totals">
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
              <span v-if="mealTotals[mealKey].alcohol_g > 0" class="macro-chip">
                <strong>{{ mealTotals[mealKey].alcohol_g.toFixed(0) }}g</strong>
                <small>Álc</small>
              </span>
            </div>
            <button v-if="mealKey !== 'other'" type="button" class="meal-add"
              :aria-label="`Adicionar alimento em ${mealLabels[mealKey]}`" @click="$emit('add-to-meal', mealKey)">
              <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2"
                  stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </div>

        <div v-if="!groupedItems[mealKey].length" class="meal-empty">
          <button v-if="yesterday[mealKey]" type="button" class="repeat-btn" @click="$emit('repeat-meal', mealKey)">
            <RotateCcw :size="14" aria-hidden="true" /> Repetir ontem · {{ yesterday[mealKey].count }} {{ yesterday[mealKey].count > 1 ? 'itens' : 'item' }} ·
            {{ Math.round(yesterday[mealKey].kcal) }} kcal
          </button>
          <span v-else class="muted">Nada registrado</span>
        </div>

        <ul v-else class="items-list">
          <li v-for="item in groupedItems[mealKey]" :key="item.originalIndex" class="food-card">
            <button type="button" class="item-main" :aria-label="`Editar ${item.label}`"
              @click="$emit('edit', item, item.originalIndex)">
              <span class="item-title">{{ item.label }}
                <span v-if="item.photoEstimate" class="photo-badge" title="Porção estimada por foto (via assistente)"><Camera :size="12" aria-hidden="true" /> estimado</span>
              </span>
              <span class="item-qty">
                {{ formatQty(item.qty) }} {{ formatUnit(item.unit, item.qty) }}
                <span class="item-macros">· P {{ item.protein_g.toFixed(0) }} · C {{ item.carbs_g.toFixed(0) }} · G {{
                  item.fat_g.toFixed(0) }}<template v-if="item.alcohol_g > 0"> · Álc {{ item.alcohol_g.toFixed(0) }}</template></span>
              </span>
            </button>
            <span class="item-kcal"><strong>{{ item.kcal.toFixed(0) }}</strong> kcal</span>
            <div class="item-actions">
              <button class="btn-icon" title="Duplicar" aria-label="Duplicar item" @click="$emit('duplicate', item)">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"
                  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <rect x="9" y="9" width="11" height="11" rx="2" />
                  <path d="M5 15V6a2 2 0 0 1 2-2h9" />
                </svg>
              </button>
              <button class="btn-icon danger" title="Remover" aria-label="Remover item"
                @click="$emit('remove', item.originalIndex)">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"
                  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5" />
                </svg>
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<script setup>
import { formatUnit } from '../utils/units';
import { Camera, Coffee, Utensils, Apple, Soup, Moon, CircleHelp, RotateCcw } from '@lucide/vue';
import { computed } from 'vue';

const props = defineProps({
  items: {
    type: Array,
    default: () => [],
  },
  // refeição -> { count, kcal } do dia anterior, para o atalho "Repetir ontem"
  yesterday: {
    type: Object,
    default: () => ({}),
  },
});

defineEmits(['remove', 'duplicate', 'edit', 'add-to-meal', 'repeat-meal']);

const mealOrder = ['breakfast', 'lunch', 'snack', 'dinner', 'supper', 'other'];
const mainMeals = ['breakfast', 'lunch', 'snack', 'dinner', 'supper'];
const mealLabels = {
  breakfast: 'Café da manhã',
  lunch: 'Almoço',
  snack: 'Lanche',
  dinner: 'Jantar',
  supper: 'Ceia',
  other: 'Outros',
};

const mealIcons = {
  breakfast: Coffee,
  lunch: Utensils,
  snack: Apple,
  dinner: Soup,
  supper: Moon,
  other: CircleHelp,
};

const qtyFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const formatQty = (value) => qtyFormatter.format(value);

const groupedItems = computed(() => {
  const groups = Object.fromEntries(mealOrder.map((meal) => [meal, []]));
  props.items.forEach((item, index) => {
    const target = groups[item.meal || 'other'] || groups.other;
    target.push({ ...item, originalIndex: index });
  });
  return groups;
});

// Todas as refeições principais aparecem (mesmo vazias, para receber o "+");
// "Outros" só quando há itens.
const visibleMeals = computed(() =>
  groupedItems.value.other.length ? [...mainMeals, 'other'] : mainMeals,
);

const mealTotals = computed(() => {
  const totals = {};
  for (const meal of mealOrder) {
    totals[meal] = groupedItems.value[meal].reduce((acc, item) => ({
      kcal: acc.kcal + item.kcal,
      protein_g: acc.protein_g + item.protein_g,
      carbs_g: acc.carbs_g + item.carbs_g,
      fat_g: acc.fat_g + item.fat_g,
      alcohol_g: acc.alcohol_g + (item.alcohol_g || 0),
    }), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, alcohol_g: 0 });
  }
  return totals;
});
</script>

<style scoped>
.meal-group {
  margin-bottom: 1rem;
  padding: 1rem 1.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-card);
}

.meal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 0.625rem;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.meal-group.is-empty .meal-header {
  padding-bottom: 0;
}

.meal-header h3 {
  margin: 0;
  color: var(--color-text-main);
  font-size: 0.95rem;
  font-weight: 600;
}

.meal-title {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.meal-count {
  color: var(--color-text-muted);
  font-size: 0.75rem;
}

.meal-header-right {
  display: flex;
  align-items: center;
  gap: 0.75rem;
}

.meal-totals {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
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

.meal-add {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-primary);
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}

.meal-add:hover,
.meal-add:focus-visible {
  background: var(--color-primary);
  color: #fff;
}

.meal-empty {
  padding: 0.5rem 0 0.125rem;
  font-size: 0.85rem;
}

.meal-icon {
  color: var(--color-primary);
  flex-shrink: 0;
}

.repeat-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.5rem 0.875rem;
  border: 1px dashed var(--color-border-hover);
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-muted);
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.repeat-btn:hover,
.repeat-btn:focus-visible {
  border-color: var(--color-primary);
  color: var(--color-primary);
}

.items-list {
  list-style: none;
  padding: 0;
  margin: 0;
  gap: 0;
}

/* Dentro do cartão da refeição os itens são linhas separadas por divisor.
   O seletor com .items-list sobrepõe a regra global `.items-list li`. */
.items-list .food-card {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.25rem 0;
  border: none;
  border-top: 1px solid var(--color-border);
  border-radius: 0;
  background: transparent;
}

.items-list .food-card:hover {
  border-color: var(--color-border);
}

.item-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  min-width: 0;
  min-height: 52px;
  padding: 0.5rem 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.item-main:hover .item-title,
.item-main:focus-visible .item-title {
  color: var(--color-primary);
}

.item-title {
  color: var(--color-text-main);
  font-size: 0.95rem;
  font-weight: 600;
  line-height: 1.35;
}

.item-qty {
  color: var(--color-text-muted);
  font-size: 0.8rem;
}

.item-kcal {
  flex-shrink: 0;
  color: var(--color-text-muted);
  font-size: 0.8rem;
  white-space: nowrap;
}

.item-kcal strong {
  color: var(--color-text-main);
  font-size: 1rem;
  font-weight: 700;
}

.item-actions {
  display: inline-flex;
  flex-shrink: 0;
}

.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 40px;
  min-height: 40px;
  padding: 0.375rem;
  border: 0;
  border-radius: var(--radius-full);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.btn-icon:hover,
.btn-icon:focus-visible {
  background: var(--color-bg-body);
  color: var(--color-text-main);
}

.btn-icon.danger:hover,
.btn-icon.danger:focus-visible {
  background: var(--color-danger-bg);
  color: var(--color-danger);
}

@media (max-width: 640px) {
  .meal-group {
    margin-bottom: 0.75rem;
    padding: 0.875rem 1rem;
  }

  .meal-header {
    gap: 0.25rem 0.75rem;
    padding-bottom: 0.5rem;
  }

  .meal-header h3 {
    font-size: 1rem;
  }

  /* Título e "+" na mesma linha; totais da refeição na linha de baixo. */
  .meal-header-right {
    display: contents;
  }

  .meal-title {
    order: 1;
    flex: 1;
    min-width: 0;
  }

  .meal-add {
    order: 2;
    width: 44px;
    height: 44px;
    margin: -0.375rem -0.375rem -0.375rem 0;
  }

  .meal-totals {
    order: 3;
    flex-basis: 100%;
    justify-content: flex-start;
    gap: 0.125rem 1rem;
  }

  .macro-chip {
    padding: 0.2rem 0;
  }

  .btn-icon {
    min-width: 44px;
    min-height: 44px;
  }

  .item-actions {
    margin-right: -0.5rem;
  }

  /* No celular os macros do item ficam só no total da refeição. */
  .item-macros {
    display: none;
  }
}

.photo-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.2rem;
  margin-left: 0.4rem;
  padding: 0.05rem 0.4rem;
  border-radius: 999px;
  font-size: 0.7rem;
  font-weight: 500;
  color: var(--muted, #64748b);
  background: color-mix(in srgb, currentColor 10%, transparent);
  vertical-align: middle;
}
</style>
