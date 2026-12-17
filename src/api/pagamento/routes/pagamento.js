"use strict";

// Nenhuma rota pública de listagem/alteração de pagamentos é exposta.
// As duas consultas exigem verificação explícita de JWT e titularidade no controller.
module.exports = {
  routes: [
    { method: 'GET', path: '/pagamentos/me', handler: 'pagamento.findMine', config: { auth: false } },
    { method: 'GET', path: '/pagamentos/:id', handler: 'pagamento.findOneMine', config: { auth: false } },
  ],
};
