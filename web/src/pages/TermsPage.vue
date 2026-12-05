<template>
  <LegalDocument title="Termos de Uso">
    <p>
      Estes Termos regem o uso do {{ LEGAL.brand }}: o aplicativo, o site e a conexão com assistentes de IA. Ao criar
      uma conta você declara que leu e aceita estes Termos e a
      <RouterLink to="/privacidade">Política de Privacidade</RouterLink>.
    </p>

    <h2>1. O que é o {{ LEGAL.brand }}</h2>
    <p>
      Um diário alimentar baseado em saldo semanal: você registra o que come, define uma meta para a semana e
      acompanha quanto ainda cabe em cada dia. Também oferece um assistente de registro no app (plano Plus) e a
      possibilidade de conectar assistentes de IA externos para registrar e consultar por conversa.
    </p>

    <h2>2. Quem pode usar</h2>
    <p>
      O serviço é para pessoas com <strong>18 anos ou mais</strong>. Você é responsável pela veracidade dos dados que
      informa e por manter a sua senha em segredo. Avise-nos se suspeitar de acesso indevido à sua conta.
    </p>

    <h2>3. Não é aconselhamento médico ou nutricional</h2>
    <div class="callout">
      O {{ LEGAL.brand }} oferece estimativas e ferramentas de organização. <strong>Não substitui</strong> médico,
      nutricionista ou outro profissional de saúde, e não faz diagnóstico nem prescrição.
    </div>
    <ul>
      <li>Calorias, macronutrientes, metas, projeções e efeito no peso são <strong>estimativas</strong>, com margem de erro. As metas respeitam um piso de segurança, mas não são individualizadas por um profissional.</li>
      <li>Procure um profissional antes de iniciar dieta restritiva, especialmente se você estiver grávida ou amamentando, tiver diabetes, doença renal ou cardiovascular, histórico de transtorno alimentar, ou usar medicamentos que afetem peso ou apetite.</li>
      <li>Se o acompanhamento de calorias ou de peso estiver causando ansiedade ou sofrimento, pare e procure ajuda profissional.</li>
    </ul>

    <h2>4. Inteligência artificial</h2>
    <ul>
      <li>O assistente do app e os assistentes externos conectados usam modelos de linguagem, que <strong>podem errar</strong>, interpretar mal um pedido ou estimar valores imprecisos.</li>
      <li>Antes de gravar no diário, o MacroWeek mostra um rascunho com os valores calculados. <strong>Confira antes de confirmar.</strong> Você é responsável pelo que confirma, e pode desfazer a última alteração dentro de 7 dias.</li>
      <li>Alimentos ausentes da base podem ser propostos pela IA e entram com selo de estimativa, sujeitos a revisão.</li>
      <li>Os assistentes externos (por exemplo Claude e ChatGPT) são serviços de terceiros, com termos e política próprios. O MacroWeek não controla o que eles fazem fora da conexão que você autorizou.</li>
    </ul>

    <h2>5. Seu conteúdo e a base de alimentos</h2>
    <p>
      O que você registra continua sendo seu. Você nos autoriza a tratá-lo apenas para prestar o serviço, conforme a
      Política de Privacidade. Alimentos que você cadastra (nome e valores nutricionais) podem passar a integrar a base
      compartilhada, disponível a todos os usuários, sem identificar você.
    </p>

    <h2>6. Uso aceitável</h2>
    <p>Você concorda em não:</p>
    <ul>
      <li>usar o serviço de forma ilegal, fraudulenta ou para prejudicar terceiros;</li>
      <li>tentar acessar contas, dados ou sistemas que não são seus, ou contornar limites e controles de segurança;</li>
      <li>sobrecarregar o serviço com chamadas automatizadas fora das integrações oferecidas;</li>
      <li>cadastrar na base de alimentos dados falsos ou enganosos de propósito;</li>
      <li>copiar, revender ou fazer engenharia reversa do serviço, salvo o que a lei permitir.</li>
    </ul>

    <h2>7. Planos e pagamentos</h2>
    <p>
      Na fase de lançamento o app é gratuito. Se e quando houver recursos pagos, o preço, a renovação e a forma de
      cancelamento serão informados antes da contratação, e o pagamento será processado por um parceiro especializado.
      A conexão com assistentes de IA externos é oferecida sem custo adicional no MacroWeek, mas o uso desses
      assistentes pode exigir plano próprio junto ao provedor deles.
    </p>

    <h2>8. Disponibilidade e mudanças</h2>
    <p>
      Trabalhamos para manter o serviço disponível, mas ele pode ter falhas, indisponibilidades e mudanças,
      especialmente nesta fase inicial. Podemos alterar, suspender ou encerrar funcionalidades; quando houver impacto
      relevante, avisaremos com antecedência razoável.
    </p>

    <h2>9. Responsabilidade</h2>
    <p>
      Na medida permitida pela lei, o MacroWeek não responde por decisões de saúde tomadas com base nas estimativas do
      serviço, por erros de modelos de linguagem de terceiros nem por indisponibilidades fora do nosso controle. Nada
      aqui limita direitos que a lei, inclusive o Código de Defesa do Consumidor, garanta a você.
    </p>

    <h2>10. Encerramento e exclusão</h2>
    <p>
      Você pode parar de usar o serviço e pedir a exclusão da conta e dos dados a qualquer momento, pelo e-mail de
      contato. Podemos suspender ou encerrar contas que violem estes Termos, com aviso quando possível.
    </p>

    <h2>11. Mudanças nestes Termos</h2>
    <p>
      Podemos atualizar estes Termos. A data da versão está no topo e, quando a mudança for relevante, pediremos novo
      aceite antes de você continuar usando o app.
    </p>

    <h2>12. Lei aplicável e contato</h2>
    <p>
      Estes Termos seguem a lei brasileira. Para dúvidas, solicitações ou reclamações:
      <a :href="`mailto:${LEGAL.contactEmail}`">{{ LEGAL.contactEmail }}</a>.
    </p>
  </LegalDocument>
</template>

<script setup>
import { RouterLink } from 'vue-router';
import LegalDocument from '../components/LegalDocument.vue';
import { LEGAL } from '../legal';
</script>
