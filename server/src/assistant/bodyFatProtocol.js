// Protocolo para o modelo do cliente estimar gordura corporal por foto. O servidor
// nunca recebe a imagem: só o número, com faixa e confiança, via log_body_fat.

const PHOTO_PROTOCOL = {
  consent_text:
    "Para estimar sua gordura corporal eu olho a foto aqui na conversa (ela é processada pelo assistente que você está usando). O MacroWeek não recebe a foto: guarda só o percentual estimado, que você pode apagar quando quiser. A foto é opcional. Posso seguir?",
  before_asking: [
    "Confirme que a pessoa tem 18 anos ou mais (não peça nem analise foto de menor de idade).",
    "Confirme o sexo biológico (as faixas de referência mudam).",
    "Peça o consentimento com o texto de consent_text e deixe claro que é opcional.",
  ],
  photos_to_request: [
    "Uma foto de frente e uma de lado, de corpo inteiro, com boa luz, câmera na altura do tronco, a uns 2 metros.",
    "Roupa justa ou de treino (shorts/top). Não peça nem aceite nudez. Sem filtros, sem pose forçada, sem contrair.",
  ],
  how_to_estimate: [
    "Estime por FAIXA, não por número exato, e informe a faixa e a confiança (low, medium ou high; por foto use no máximo medium).",
    "Use referências visuais: homem 6–13% abdômen definido e veias aparentes; 14–17% atlético, contorno do abdômen visível; 18–24% médio, sem definição, barriga leve; 25% ou mais, acúmulo evidente na cintura. Mulher: 14–20% muito definida; 21–24% atlética; 25–31% média; 32% ou mais acima da média.",
    "Considere iluminação, ângulo, postura e roupa; se a foto for ruim, diga e peça outra ou ofereça o caminho manual.",
    "Diga que o erro típico de estimativa por foto é de 3 a 5 pontos percentuais e que bioimpedância, DEXA ou adipômetro são mais confiáveis.",
  ],
  after_estimate: [
    "Mostre a faixa e o valor central e pergunte se o usuário concorda ou quer corrigir.",
    "Só com o \"sim\" explícito chame log_body_fat com source=photo_estimate, pct, low, high, confidence e adult_confirmed=true (primeiro sem confirm, para a prévia; depois com confirm=true).",
  ],
  boundaries: [
    "Não comente aparência além da estimativa, não compare com padrões de beleza e não use tom de julgamento.",
    "Sinais de transtorno alimentar (culpa intensa, jejuns extremos, purgação, obsessão com o corpo): não estime nem incentive restrição; acolha e recomende ajuda profissional.",
    "Se você não puder ou preferir não estimar por foto, não force: ofereça o caminho manual (o usuário informa o % que já sabe) ou pular.",
    "Nunca descreva a foto em detalhes, não a repita nem a salve.",
  ],
};

module.exports = { PHOTO_PROTOCOL };
