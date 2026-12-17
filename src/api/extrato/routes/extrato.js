"use strict";

// HU35: operações legadas somente leitura; criar/alterar extrato por entrada
// controlada pelo cliente permitiria atribuir titularidade ou pagamento.
// Novos pedidos são criados pelo POST /api/pedidos (HU03).
module.exports = {
  routes: [
    { method: 'GET', path: '/extratoes', handler: 'extrato.find', config: { auth: false } },
    { method: 'GET', path: '/extratoes/:id', handler: 'extrato.findOne', config: { auth: false } },
  ],
};
