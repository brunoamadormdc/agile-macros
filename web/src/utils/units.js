// Unidades de medida exibidas ao lado da quantidade ("2 colheres de sopa").
// O diário guarda a unidade no singular ("colher de sopa"); o plural só existe
// na exibição.

const FIXED = new Set(['g', 'kg', 'mg', 'ml', 'l', 'kcal']);
const IRREGULAR = { pão: 'pães', 'pão francês': 'pães franceses', mão: 'mãos' };

function pluralizeWord(word) {
  const lower = word.toLowerCase();
  if (IRREGULAR[lower]) return IRREGULAR[lower];
  if (lower.endsWith('ão')) return `${word.slice(0, -2)}ões`;
  if (/[rz]$/.test(lower)) return `${word}es`;
  if (lower.endsWith('m')) return `${word.slice(0, -1)}ns`;
  if (lower.endsWith('l')) return `${word.slice(0, -1)}is`;
  if (lower.endsWith('s')) return word;
  return `${word}s`;
}

// Singular até 1 (inclusive); plural acima. Só o núcleo ("colher") varia.
export function formatUnit(unit, qty) {
  const text = String(unit || '').trim();
  if (!text || FIXED.has(text.toLowerCase()) || !(Number(qty) > 1)) return text;
  const [head, ...rest] = text.split(' ');
  return [pluralizeWord(head), ...rest].join(' ');
}
