'use strict';

// O projeto usa rotas customizadas de notificações com autenticação JWT no
// controlador. Não registrar permissões para ações inexistentes (como find).
// Também remove entradas antigas criadas por versões anteriores do bootstrap.
async function limparPermissoesLegadasNotificacao(strapi) {
  const permission = strapi.query('plugin::users-permissions.permission');
  const actions = [
    'api::notificacao.notificacao.find',
    'api::notificacao.notificacao.findOne',
    'api::notificacao.notificacao.create',
    'api::notificacao.notificacao.update',
    'api::notificacao.notificacao.delete',
  ];
  for (const action of actions) {
    const antigas = await permission.findMany({ where: { action } });
    for (const antiga of antigas) await permission.delete({ where: { id: antiga.id } });
  }
}

module.exports = {
  /**
   * An asynchronous register function that runs before
   * your application is initialized.
   *
   * This gives you an opportunity to extend code.
   */
  register( strapi ) {
    
  },

  /**
   * An asynchronous bootstrap function that runs before
   * your application gets started.
   *
   * This gives you an opportunity to set up your data model,
   * run jobs, or perform some special logic.
   */


  bootstrap({ strapi }) {
    const { EventEmitter } = require('events');
    strapi.agromartEvents = new EventEmitter();
    strapi.agromartEvents.setMaxListeners(1000);
    const tracked = [
      'api::pagamento.pagamento', 'api::pedido.pedido', 'api::assinatura.assinatura',
      'api::plano.plano', 'api::cesta.cesta', 'api::produto-avulso.produto-avulso',
    ];
    strapi.db.lifecycles.subscribe({
      models: tracked,
      afterCreate(event) { strapi.agromartEvents.emit('change', { model: event.model.uid }); },
      afterUpdate(event) { strapi.agromartEvents.emit('change', { model: event.model.uid }); },
      afterDelete(event) { strapi.agromartEvents.emit('change', { model: event.model.uid }); },
    });
    // As permissões das rotas padrão são administradas no painel do Strapi.
    // Não criar permissões indiscriminadamente em cada reinicialização.
    limparPermissoesLegadasNotificacao(strapi).catch(error => {
      strapi.log.error(`Falha ao limpar permissões antigas de notificações: ${error.message}`);
    });
  },
};
