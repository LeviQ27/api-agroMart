"use strict";

// Nenhuma rota pública de listagem/alteração de pagamentos é exposta.
// As consultas e o envio exigem verificação explícita de JWT e titularidade no controller.
module.exports = {
  routes: [
    { method: 'GET', path: '/pagamentos/me', handler: 'pagamento.findMine', config: { auth: false } },
    { method: 'GET', path: '/pagamentos/:id', handler: 'pagamento.findOneMine', config: { auth: false } },
    { method: 'POST', path: '/pagamentos/:id/comprovante', handler: 'pagamento.uploadReceipt', config: { auth: false } },
  ],
};
