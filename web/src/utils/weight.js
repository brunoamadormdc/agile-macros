// Cálculos de peso no cliente: tendência (média móvel) e geometria do gráfico.

const DAY_MS = 24 * 60 * 60 * 1000;

const toTime = (iso) => new Date(`${iso}T00:00:00Z`).getTime();

// Média móvel de `windowDays` dias corridos terminando em cada registro. O peso do
// dia oscila (líquido, sódio, horário); a média suaviza e mostra a tendência real.
export function movingAverage(entries, windowDays = 7) {
  return entries.map((entry, index) => {
    const end = toTime(entry.date);
    const inWindow = [];
    for (let i = index; i >= 0; i -= 1) {
      if (end - toTime(entries[i].date) >= windowDays * DAY_MS) break;
      inWindow.push(entries[i].weightKg);
    }
    const mean = inWindow.reduce((sum, value) => sum + value, 0) / inWindow.length;
    return { date: entry.date, weightKg: Math.round(mean * 10) / 10 };
  });
}

// Pontos do gráfico em coordenadas SVG. O eixo x é proporcional às datas (dias sem
// registro deixam espaço) e o eixo y se ajusta ao intervalo dos dados e da meta.
export function buildChart(entries, average, goalKg, { width = 320, height = 150, pad = 12 } = {}) {
  if (!entries.length) return null;
  const times = entries.map((entry) => toTime(entry.date));
  const minT = Math.min(...times);
  const maxT = Math.max(...times);
  const values = [...entries.map((entry) => entry.weightKg), ...average.map((point) => point.weightKg)];
  if (goalKg) values.push(goalKg);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (max - min < 1) {
    min -= 0.5;
    max += 0.5;
  }
  const margin = (max - min) * 0.1;
  min -= margin;
  max += margin;

  const x = (iso) => (maxT === minT ? width / 2 : pad + ((toTime(iso) - minT) / (maxT - minT)) * (width - 2 * pad));
  const y = (kg) => pad + (1 - (kg - min) / (max - min)) * (height - 2 * pad);
  const point = (item) => ({ x: Math.round(x(item.date) * 10) / 10, y: Math.round(y(item.weightKg) * 10) / 10 });

  return {
    width,
    height,
    dots: entries.map(point),
    line: average.map(point).map((p) => `${p.x},${p.y}`).join(' '),
    goalY: goalKg ? Math.round(y(goalKg) * 10) / 10 : null,
    min: Math.round((min + margin) * 10) / 10,
    max: Math.round((max - margin) * 10) / 10,
  };
}

const kgFormatter = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
export const formatKg = (value) => (value === null || value === undefined ? '—' : `${kgFormatter.format(value)} kg`);

// "+0,3 kg" / "−0,4 kg" (com sinal de menos tipográfico)
export function formatDeltaKg(value) {
  if (value === null || value === undefined) return '—';
  if (value === 0) return '0,0 kg';
  return `${value > 0 ? '+' : '−'}${kgFormatter.format(Math.abs(value))} kg`;
}
