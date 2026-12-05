// Confere se cada e-mail de ADMIN_EMAILS já tem conta (somente leitura).
// Um e-mail de admin sem conta é um risco: quem se cadastrasse primeiro com ele viraria admin
// (o cadastro agora recusa esses e-mails, mas a conta de admin precisa existir para ser usada).
// Imprime os e-mails mascarados. Uso: npm --prefix server run check-admins

const env = require("../config/env");
const { connectDb } = require("../config/db");
const User = require("../models/User");

const mask = (email) => email.replace(/^(.).*(@.*)$/, "$1***$2");

(async () => {
  if (!env.adminEmails.length) {
    console.log("ADMIN_EMAILS está vazio: ninguém tem acesso ao painel /admin.");
    process.exit(0);
  }
  await connectDb();
  let missing = 0;
  for (const email of env.adminEmails) {
    const exists = Boolean(await User.exists({ email }));
    if (!exists) missing += 1;
    console.log(`${exists ? "cadastrado    " : "NÃO CADASTRADO"}  ${mask(email)}`);
  }
  console.log(missing ? `\n${missing} e-mail(s) de admin sem conta.` : "\nTodos os e-mails de admin têm conta.");
  process.exit(missing ? 1 : 0);
})().catch((error) => {
  console.error("Falha:", error.message);
  process.exit(2);
});
