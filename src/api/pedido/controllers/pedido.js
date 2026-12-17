"use strict";

const { getAuthenticatedUser } = require('../services/autenticacao');

const respondError = (ctx, error) => {
  ctx.status = Number(error.status) || 400;
  ctx.body = { error: { message: error.message || 'Falha ao processar pedido.' } };
};

module.exports = {
  async create(ctx) {
    try {
      const user = await getAuthenticatedUser(ctx, strapi);
      if (!user) return ctx.unauthorized('Autenticação obrigatória.');
      const body = ctx.request.body?.data ?? ctx.request.body ?? {};
      const pedido = await strapi.service('api::pedido.pedido').createPedido(body, user);
      ctx.status = 201;
      ctx.body = { data: pedido };
    } catch (error) {
      respondError(ctx, error);
    }
  },
  async findMine(ctx) {
    try {
      const user = await getAuthenticatedUser(ctx, strapi);
      if (!user) return ctx.unauthorized('Autenticação obrigatória.');
      const pedidos = await strapi.service('api::pedido.pedido').findMine(user.id);
      ctx.body = { data: pedidos };
    } catch (error) {
      respondError(ctx, error);
    }
  },
};
