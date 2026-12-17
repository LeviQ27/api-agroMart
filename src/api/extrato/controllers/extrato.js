"use strict";

const { getAuthenticatedUser } = require('../../pedido/services/autenticacao');
const { getId } = require('../services/consulta-agricultor');
const { toPrivateExtrato } = require('../services/privacidade');

// HU35: dados pessoais não são entregues pelo endpoint de extratos.
// Consulta apenas a identidade do token, ignorando filtros user/loja da URL.
module.exports = {
  async find(ctx) {
    try {
      const user = await getAuthenticatedUser(ctx, strapi);
      if (!user) return ctx.unauthorized('Autenticação obrigatória.');
      const records = await strapi.entityService.findMany('api::extrato.extrato', {
        filters: { user: { id: user.id } },
        populate: ['user', 'loja', 'itens'],
        sort: { createdAt: 'desc' }, limit: 100,
      });
      ctx.body = {
        data: (Array.isArray(records) ? records : [])
          .filter(row => getId(row.user) === Number(user.id))
          .map(toPrivateExtrato),
      };
    } catch (_) {
      return ctx.internalServerError('Falha ao consultar extratos.');
    }
  },
  async findOne(ctx) {
    try {
      const user = await getAuthenticatedUser(ctx, strapi);
      if (!user) return ctx.unauthorized('Autenticação obrigatória.');
      const id = getId(ctx.params?.id);
      if (!id) return ctx.badRequest('Identificador inválido.');
      const record = await strapi.entityService.findOne('api::extrato.extrato', id, {
        populate: ['user', 'loja', 'itens'],
      });
      if (!record || getId(record.user) !== Number(user.id)) return ctx.notFound('Extrato não encontrado.');
      ctx.body = { data: toPrivateExtrato(record) };
    } catch (_) {
      return ctx.internalServerError('Falha ao consultar extrato.');
    }
  },
};
