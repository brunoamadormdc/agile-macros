// Alimentos dos casos de avaliação. A referência de cada porção vem do próprio
// banco (macros do `food`, peso da `measure` ou `gramsPerUnit`), então o erro
// medido é o do assistente, não de divergência entre tabelas.
//
// one/many: como a porção aparece no relato ("1 fatia de mamão", "2 fatias de
// mamão"). bare: como alguém diria sem informar a quantidade.

const B = "breakfast";
const L = "lunch";
const D = "dinner";
const S = "snack";

module.exports = [
  { key: "pao", food: "Pão francês", gramsPerUnit: 50, one: "pão francês", many: "pães franceses", bare: "pão", counts: [1, 2, 3], meals: [B] },
  { key: "pao_forma", food: "Pão de forma industrializado de qualquer marca", measure: "fatia", one: "fatia de pão de forma", many: "fatias de pão de forma", bare: "pão de forma", counts: [2, 3], meals: [B, S] },
  { key: "ovo_cozido", food: "Ovo de galinha Cozido(a)", measure: "unidade", one: "ovo cozido", many: "ovos cozidos", bare: "ovos", counts: [1, 2, 3], meals: [B, L] },
  { key: "ovo_frito", food: "Ovo de galinha Frito(a)", measure: "unidade", one: "ovo frito", many: "ovos fritos", bare: "ovo", counts: [1, 2], meals: [B, D] },
  { key: "banana", food: "Banana (ouro, prata, d´água, da terra, etc.) Cru(a)", measure: "unidade", one: "banana", many: "bananas", bare: "banana", counts: [1, 2], meals: [B, S] },
  { key: "laranja", food: "Laranja (pera, seleta, lima, da terra, etc.)", measure: "unidade", one: "laranja", many: "laranjas", bare: "laranja", counts: [1, 2], meals: [B, S] },
  { key: "mamao", food: "Mamão", measure: "fatia", one: "fatia de mamão", many: "fatias de mamão", bare: "mamão", counts: [1, 2], meals: [B, S] },
  { key: "melancia", food: "Melancia", measure: "fatia", one: "fatia de melancia", many: "fatias de melancia", bare: "melancia", counts: [1, 2], meals: [S] },
  { key: "abacate", food: "Abacate", measure: "fatia", one: "fatia de abacate", many: "fatias de abacate", bare: "abacate", counts: [1, 2], meals: [B, S] },
  { key: "morango", food: "Morango", measure: "unidade", one: "morango", many: "morangos", bare: "morangos", counts: [6, 10], meals: [S] },
  { key: "queijo_minas", food: "Queijo, minas, frescal", gramsPerUnit: 1, one: "g de queijo minas frescal", many: "g de queijo minas frescal", bare: "queijo minas", counts: [30, 50], meals: [B, S] },
  { key: "presunto", food: "Presunto", measure: "fatia", one: "fatia de presunto", many: "fatias de presunto", bare: "presunto", counts: [2, 3], meals: [B, S] },
  { key: "leite", food: "Leite de vaca integral", measure: "copo", one: "copo de leite integral", many: "copos de leite integral", bare: "leite", counts: [1, 2], meals: [B, S] },
  { key: "cafe_leite", food: "Café com leite", measure: "xícara de chá", one: "xícara de café com leite", many: "xícaras de café com leite", bare: "café com leite", counts: [1, 2], meals: [B, S] },
  { key: "suco_laranja", food: "Suco de laranja", measure: "copo", one: "copo de suco de laranja", many: "copos de suco de laranja", bare: "suco de laranja", counts: [1, 2], meals: [B, L, S] },
  { key: "iogurte", food: "Iogurte natural", measure: "copo americano", one: "copo americano de iogurte natural", many: "copos americanos de iogurte natural", bare: "iogurte natural", counts: [1, 2], meals: [B, S] },
  { key: "aveia", food: "Aveia em flocos", measure: "colher de sopa", one: "colher de sopa de aveia em flocos", many: "colheres de sopa de aveia em flocos", bare: "aveia", counts: [2, 3], meals: [B, S] },
  { key: "granola", food: "Granola", measure: "colher de sopa", one: "colher de sopa de granola", many: "colheres de sopa de granola", bare: "granola", counts: [2, 3], meals: [B, S] },
  { key: "cuscuz", food: "Cuscuz", measure: "fatia", one: "fatia de cuscuz", many: "fatias de cuscuz", bare: "cuscuz", counts: [1, 2], meals: [B] },
  { key: "pao_queijo", food: "Pão de queijo", measure: "unidade", one: "pão de queijo", many: "pães de queijo", bare: "pão de queijo", counts: [3, 4, 5], meals: [B, S] },
  { key: "mel", food: "Mel", measure: "colher de sopa", one: "colher de sopa de mel", many: "colheres de sopa de mel", bare: "mel", counts: [1, 2], meals: [B, S] },
  { key: "pipoca", food: "Pipoca doce ou salgada", measure: "porção", one: "porção de pipoca", many: "porções de pipoca", bare: "pipoca", counts: [1, 2], meals: [S] },
  { key: "chocolate", food: "Chocolate ao Leite", gramsPerUnit: 1, one: "g de chocolate ao leite", many: "g de chocolate ao leite", bare: "chocolate", counts: [25, 40], meals: [S] },
  { key: "arroz", food: "Arroz (polido, parboilizado, agulha, agulhinha, etc.)", measure: "colher de servir", one: "colher de servir de arroz", many: "colheres de servir de arroz", bare: "arroz", counts: [2, 3, 4], meals: [L, D] },
  { key: "feijao", food: "Feijão (preto, mulatinho, roxo, rosinha, etc.)", measure: "colher de servir", one: "colher de servir de feijão preto cozido", many: "colheres de servir de feijão preto cozido", bare: "feijão", counts: [1, 2, 3], meals: [L, D] },
  { key: "macarrao", food: "Macarrão  Cozido(a)", measure: "prato raso", one: "prato raso de macarrão cozido", many: "pratos rasos de macarrão cozido", bare: "macarrão", counts: [1], meals: [L, D] },
  { key: "batata", food: "Batata-inglesa Cozido(a)", measure: "unidade", one: "batata cozida", many: "batatas cozidas", bare: "batata", counts: [1, 2], meals: [L, D] },
  { key: "carne_moida", food: "Carne moída Cozido(a)", measure: "colher de servir", one: "colher de servir de carne moída", many: "colheres de servir de carne moída", bare: "carne moída", counts: [2, 3], meals: [L, D] },
  { key: "frango", food: "Peito de Frango Magro (cozido)", gramsPerUnit: 1, one: "g de peito de frango cozido", many: "g de peito de frango cozido", bare: "frango", counts: [100, 150, 200], meals: [L, D] },
  { key: "atum", food: "Atum em conserva", gramsPerUnit: 1, one: "g de atum em conserva", many: "g de atum em conserva", bare: "atum", counts: [60, 80, 120], meals: [L, D, S] },
  { key: "salsicha", food: "Salsicha em conserva", measure: "unidade", one: "salsicha", many: "salsichas", bare: "salsicha", counts: [2, 3], meals: [L, D] },
  { key: "brocolis", food: "Brócolis Cozido(a)", measure: "colher de servir", one: "colher de servir de brócolis cozido", many: "colheres de servir de brócolis cozido", bare: "brócolis", counts: [2, 3], meals: [L, D] },
  { key: "lentilha", food: "Lentilha", measure: "concha", one: "concha de lentilha", many: "conchas de lentilha", bare: "lentilha", counts: [1, 2], meals: [L, D] },
  { key: "grao_bico", food: "Grão de bico", measure: "colher de servir", one: "colher de servir de grão de bico", many: "colheres de servir de grão de bico", bare: "grão de bico", counts: [2, 3], meals: [L, D] },
  { key: "mandioca", food: "Mandioca Cozido(a)", measure: "pedaço", one: "pedaço de mandioca cozida", many: "pedaços de mandioca cozida", bare: "mandioca", counts: [1, 2], meals: [L, D] },
  { key: "tomate", food: "Tomate", measure: "unidade", one: "tomate", many: "tomates", bare: "tomate", counts: [1, 2], meals: [L, D] },
  { key: "azeite", food: "Azeite de oliva", measure: "colher de sopa", one: "colher de sopa de azeite", many: "colheres de sopa de azeite", bare: "azeite", counts: [1, 2], meals: [L, D] },
];
