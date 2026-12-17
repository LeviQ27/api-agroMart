"use strict";

// A autenticação é validada explicitamente no controller para não depender
// de permissões públicas acidentalmente habilitadas no Strapi.
module.exports = {
  routes: [
    { method: 'POST', path: '/pedidos', handler: 'pedido.create', config: { auth: false } },
    { method: 'GET', path: '/pedidos/me', handler: 'pedido.findMine', config: { auth: false } },
    { method: 'GET', path: '/pedidos/:id/pix', handler: 'pedido.findPix', config: { auth: false } },
  ],
};
