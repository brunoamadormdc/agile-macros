<template>
  <LegalDocument title="Política de Privacidade">
    <p>
      Esta política explica quais dados pessoais o {{ LEGAL.brand }} trata, para quê, com quem compartilha, por quanto
      tempo guarda e como você exerce seus direitos, conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, LGPD).
    </p>

    <div class="callout">
      <strong>Resumo.</strong> Guardamos o que você registra (diário, peso, metas) para o app funcionar. Esses dados
      podem revelar informações sobre a sua saúde, por isso pedimos o seu consentimento específico. Não vendemos dados
      nem mostramos anúncios. Você pode baixar seus dados e excluir a conta a qualquer momento em
      <RouterLink to="/account">Conta</RouterLink>, ou pedir acesso, correção, exportação ou exclusão por
      <a :href="`mailto:${LEGAL.contactEmail}`">{{ LEGAL.contactEmail }}</a>.
    </div>

    <h2>1. Quem é o responsável</h2>
    <p>
      O {{ LEGAL.brand }} é o controlador dos dados tratados no aplicativo (app.macroweek.com.br), na API e no site.
      Para qualquer assunto de privacidade, inclusive falar com o encarregado pelo tratamento de dados (DPO), escreva
      para <a :href="`mailto:${LEGAL.contactEmail}`">{{ LEGAL.contactEmail }}</a>.
    </p>

    <h2>2. Dados que tratamos</h2>
    <table>
      <thead>
        <tr><th>Dado</th><th>O que é</th><th>De onde vem</th></tr>
      </thead>
      <tbody>
        <tr><td>Conta</td><td>E-mail, senha (guardada somente como hash, nunca em texto), plano e datas de criação e acesso.</td><td>Você, no cadastro</td></tr>
        <tr><td>Diário alimentar</td><td>Alimentos, quantidades, refeição, data, calorias e macronutrientes de cada item.</td><td>Você (no app, pelo assistente ou por um assistente conectado)</td></tr>
        <tr><td>Perfil e metas</td><td>Objetivo, ritmo, sexo, idade, peso, altura, nível de atividade, percentual de gordura (se informado) e metas semanais.</td><td>Você</td></tr>
        <tr><td>Peso e composição corporal</td><td>Pesos registrados, peso-meta e registros de percentual de gordura (valor, faixa, origem e confiança). <strong>A foto usada para estimar gordura não é enviada nem guardada pelo MacroWeek.</strong></td><td>Você</td></tr>
        <tr><td>Refeições salvas</td><td>Refeições que você nomeia para repetir depois.</td><td>Você</td></tr>
        <tr><td>Assistente do app (plano Plus)</td><td>Mensagens da conversa e rascunhos de registro. Conversas são apagadas automaticamente após 30 dias.</td><td>Você</td></tr>
        <tr><td>Conexões com assistentes de IA</td><td>Qual aplicativo foi autorizado, datas de conexão e de último uso, e as credenciais de acesso (tokens), que você pode revogar.</td><td>Você, ao autorizar</td></tr>
        <tr><td>Uso do serviço</td><td>Eventos como páginas vistas, cliques em botões do site, cadastro, login e quais ferramentas foram usadas, ligados a um identificador anônimo do navegador ou à sua conta. Não incluem o conteúdo do diário.</td><td>Automática</td></tr>
        <tr><td>Pagamento</td><td>Identificadores de cliente e assinatura e a situação do plano. Dados de cartão ficam com o processador de pagamentos e não passam por nós.</td><td>Processador de pagamentos</td></tr>
        <tr><td>Contato comercial</td><td>Nome, e-mail, telefone e observação, se você enviar um formulário de interesse. Apagados 12 meses após o envio.</td><td>Você</td></tr>
        <tr><td>Dados técnicos</td><td>Endereço IP, data e hora e rota acessada, em registros do servidor e para limitar abusos.</td><td>Automática</td></tr>
      </tbody>
    </table>

    <h2>3. Dados de saúde (dados sensíveis)</h2>
    <p>
      Peso, percentual de gordura, metas de calorias e o seu histórico alimentar podem permitir inferências sobre a sua
      saúde. A LGPD trata dados de saúde como sensíveis (art. 5º, II). Por isso:
    </p>
    <ul>
      <li>pedimos o seu <strong>consentimento específico e destacado</strong> no cadastro (art. 11, I);</li>
      <li>usamos esses dados apenas para entregar as funções do app que você utiliza, como calcular metas, saldo semanal e sugestões;</li>
      <li>você pode <strong>revogar o consentimento</strong> a qualquer momento. Sem ele não conseguimos prestar o serviço, e solicitaremos a exclusão da sua conta e dos seus dados.</li>
    </ul>

    <h2>4. Para que usamos e em qual base legal</h2>
    <table>
      <thead>
        <tr><th>Finalidade</th><th>Base legal</th></tr>
      </thead>
      <tbody>
        <tr><td>Criar e manter a sua conta; guardar o diário, o peso e as metas; calcular o saldo semanal; responder pelo assistente e pelos assistentes conectados</td><td>Execução do contrato (art. 7º, V) e, para dados de saúde, consentimento (art. 11, I)</td></tr>
        <tr><td>Recuperação de senha e avisos essenciais da conta por e-mail</td><td>Execução do contrato</td></tr>
        <tr><td>Segurança, prevenção a fraude e abuso, limites de uso</td><td>Legítimo interesse (art. 7º, IX) e, para dados sensíveis, garantia da prevenção à fraude e à segurança (art. 11, II, g)</td></tr>
        <tr><td>Métricas de uso para melhorar o produto (sem o conteúdo do diário)</td><td>Legítimo interesse</td></tr>
        <tr><td>Cobrança e obrigações fiscais</td><td>Execução do contrato e cumprimento de obrigação legal (art. 7º, II)</td></tr>
        <tr><td>Resposta a solicitações suas e defesa em processos</td><td>Cumprimento de obrigação legal e exercício regular de direitos (art. 7º, VI)</td></tr>
      </tbody>
    </table>

    <h2>5. Com quem compartilhamos</h2>
    <p>Não vendemos dados pessoais nem usamos publicidade de terceiros. Compartilhamos apenas o necessário com:</p>
    <ul>
      <li><strong>Hospedagem e infraestrutura</strong>, que armazenam o banco de dados e executam o serviço.</li>
      <li><strong>Processador de pagamentos (Stripe)</strong>, quando houver plano pago.</li>
      <li><strong>Provedor de e-mail</strong>, para enviar a recuperação de senha.</li>
      <li>
        <strong>Provedores de modelos de linguagem</strong>, quando você usa o assistente do app ou lê um rótulo por
        foto: enviamos a sua mensagem e os dados do diário necessários para responder (ou a imagem do rótulo) e
        recebemos a resposta. Usamos provedores compatíveis com a API de chat de modelos de linguagem, como a OpenAI,
        que podem ser trocados ao longo do tempo. Não guardamos a imagem do rótulo.
      </li>
      <li><strong>Open Food Facts</strong>, base pública consultada pelo código de barras de um produto. Enviamos só o número do código.</li>
    </ul>

    <h2>6. Assistentes de IA que você conecta (Claude, ChatGPT e similares)</h2>
    <p>
      Você pode autorizar um assistente de IA a acessar o seu diário pelo MacroWeek. Ao autorizar, o assistente passa a
      poder ler o seu diário, metas, peso e refeições salvas e a fazer registros em seu nome (refeições, peso, gordura
      corporal e metas). Registros no diário, mudanças de meta e de gordura corporal passam por uma prévia e só valem
      depois da sua confirmação na conversa; o peso é registrado quando você pede.
    </p>
    <ul>
      <li>O que o assistente recebe do MacroWeek passa a ficar também no histórico da conversa <strong>dele</strong>, que é tratado conforme a política do provedor do assistente (por exemplo Anthropic ou OpenAI), e não por nós.</li>
      <li>Fotos que você enviar ao assistente (corpo, rótulo, código de barras) ficam na conversa com ele e <strong>não chegam ao MacroWeek</strong>; recebemos apenas os números que ele extrair.</li>
      <li>Você pode desconectar a qualquer momento em <RouterLink to="/connections">Conexões</RouterLink>; o acesso termina de imediato.</li>
    </ul>

    <h2>7. Transferência internacional</h2>
    <p>
      Alguns provedores acima (pagamento, modelos de linguagem, e-mail e os próprios assistentes de IA) podem processar
      dados em outros países. Isso acontece para prestar o serviço que você solicitou, e escolhemos provedores com
      políticas próprias de proteção de dados, conforme o art. 33 da LGPD.
    </p>

    <h2>8. Por quanto tempo guardamos</h2>
    <table>
      <thead>
        <tr><th>Dado</th><th>Prazo</th></tr>
      </thead>
      <tbody>
        <tr><td>Diário, peso, gordura corporal, metas, refeições salvas e conta</td><td>Enquanto a conta existir; apagados do banco de dados na hora em que você exclui a conta no app (cópias em backups de rotina expiram com a rotação dos backups)</td></tr>
        <tr><td>Conversas do assistente do app</td><td>30 dias após a última mensagem</td></tr>
        <tr><td>Rascunhos de registro pendentes</td><td>24 horas</td></tr>
        <tr><td>Registro de alterações confirmadas (usado para desfazer)</td><td>7 dias</td></tr>
        <tr><td>Credenciais das conexões com assistentes</td><td>Até expirarem ou serem revogadas por você</td></tr>
        <tr><td>Eventos de uso</td><td>Até 400 dias</td></tr>
        <tr><td>Registros técnicos do servidor</td><td>Pelo tempo necessário à segurança e à solução de problemas</td></tr>
        <tr><td>Dados de cobrança</td><td>Pelos prazos exigidos pela legislação fiscal</td></tr>
      </tbody>
    </table>
    <p>
      Alimentos que você cadastra e que passam a integrar a base compartilhada de alimentos contêm apenas dados
      nutricionais do produto, sem ligação com a sua conta para os demais usuários.
    </p>

    <h2>9. Seus direitos</h2>
    <p>Pela LGPD (art. 18) você pode, a qualquer momento e gratuitamente:</p>
    <ul>
      <li>confirmar que tratamos dados seus e acessá-los;</li>
      <li>corrigir dados incompletos, inexatos ou desatualizados;</li>
      <li>pedir anonimização, bloqueio ou eliminação de dados desnecessários ou tratados em desacordo com a lei;</li>
      <li>pedir a portabilidade dos dados;</li>
      <li>obter informação sobre com quem compartilhamos dados;</li>
      <li>eliminar os dados tratados com base no consentimento e revogar o consentimento;</li>
      <li>se opor a tratamento feito com base em legítimo interesse.</li>
    </ul>
    <p>
      Você pode exercer o acesso, a portabilidade e a eliminação por conta própria, no app, em
      <RouterLink to="/account">Conta</RouterLink>: ali baixa uma cópia dos seus dados em arquivo JSON e exclui a conta.
      Ao excluir, os dados são apagados do nosso banco de dados imediatamente; cópias em backups de rotina expiram com
      a rotação dos backups. Para esses ou qualquer outro direito, você também pode escrever para
      <a :href="`mailto:${LEGAL.contactEmail}`">{{ LEGAL.contactEmail }}</a> a partir do e-mail da conta; respondemos em
      até 15 dias. Peso e refeições também podem ser apagados dentro do app, e conexões podem ser revogadas em
      <RouterLink to="/connections">Conexões</RouterLink>. Você também pode apresentar reclamação à Autoridade Nacional
      de Proteção de Dados (ANPD).
    </p>

    <h2>10. Segurança</h2>
    <p>
      Usamos conexão criptografada (HTTPS), guardamos senhas apenas como hash, limitamos o acesso aos dados à própria
      conta, exigimos autorização explícita para conectar assistentes e limitamos a frequência de chamadas. Nenhum
      sistema é totalmente seguro; se houver um incidente que possa causar risco ou dano relevante, comunicaremos você e
      a ANPD, conforme o art. 48 da LGPD.
    </p>

    <h2>11. Crianças e adolescentes</h2>
    <p>O {{ LEGAL.brand }} é destinado a maiores de 18 anos. Não coletamos conscientemente dados de menores; se identificarmos, excluiremos a conta.</p>

    <h2>12. Cookies e armazenamento local</h2>
    <p>
      Não usamos cookies de publicidade. O app guarda no seu navegador (armazenamento local) apenas o necessário para
      funcionar: o token de sessão, a preferência de tema, um identificador anônimo para métricas de uso e o
      identificador da conversa do assistente. Ao sair da conta, o token é removido.
    </p>

    <h2>13. Mudanças nesta política</h2>
    <p>
      Podemos atualizar esta política. A data da versão está no topo. Quando a mudança for relevante, pediremos que você
      leia e aceite novamente antes de continuar usando o app.
    </p>

    <h2>14. Contato</h2>
    <p><a :href="`mailto:${LEGAL.contactEmail}`">{{ LEGAL.contactEmail }}</a></p>
  </LegalDocument>
</template>

<script setup>
import { RouterLink } from 'vue-router';
import LegalDocument from '../components/LegalDocument.vue';
import { LEGAL } from '../legal';
</script>
