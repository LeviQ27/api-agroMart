'use strict';

// Autenticação JWT e verificação de titularidade são obrigatórias no serviço HU02.
// auth:false evita depender de permissões públicas configuradas no painel Strapi.
module.exports = {
  routes: [
    {
      method: 'GET',
      path: '/agricultor/pedidos-pagamentos',
      handler: 'consulta-agricultor.find',
      config: { auth: false },
    },
    {
      method: 'GET',
      path: '/agricultor/pedidos-pagamentos/:id',
      handler: 'consulta-agricultor.findOne',
      config: { auth: false },
    },
  ],
};
