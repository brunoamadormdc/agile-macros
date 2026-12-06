// Checagens de coerência dos macros por 100 g/ml, compartilhadas pelo importador
// do Open Food Facts e pela leitura de rótulos por foto. Retorna o motivo da
// rejeição ou null quando os valores são plausíveis.

function checkMacros({ calories, protein, carbs, fat, alcohol }) {
  // `alcohol` (g) é opcional: 7 kcal/g, e não é carboidrato.
  const alc = alcohol === undefined || alcohol === null ? 0 : alcohol;
  const values = [calories, protein, carbs, fat, alc];
  if (values.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
    return "macros_incompletos";
  }
  if (values.some((value) => value < 0)) return "macros_negativos";
  if (calories > 900 || protein > 100 || carbs > 100 || fat > 100 || alc > 100) {
    return "valor_impossivel";
  }
  if (protein + carbs + fat + alc > 100.5) return "macros_acima_de_100g";

  // Calorias declaradas devem bater, com folga, com 4/4/9 kcal por grama
  // (fibra, polióis e álcool explicam parte da diferença).
  const estimated = 4 * protein + 4 * carbs + 9 * fat + 7 * alc;
  if (calories > estimated * 1.3 + 30 || calories < estimated * 0.6 - 30) {
    return "calorias_incoerentes";
  }
  return null;
}

module.exports = { checkMacros };
