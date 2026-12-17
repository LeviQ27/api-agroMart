"use strict";

/**
 * extrato controller
 */
const {
  transformObjectKeys,
} = require("../../../middlewares/helpers/transformObject");
const { createCoreController } = require("@strapi/strapi").factories;

module.exports = createCoreController("api::extrato.extrato", ({ strapi }) => ({
  // HU02: o endpoint legado também exige autenticação para impedir consultas globais.
  async find(ctx) {
    try {
      const authorization = String(ctx.request.header.authorization || '');
      const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
      if (!match) return ctx.unauthorized('Autenticação obrigatória.');
      let decoded;
      try {
        decoded = await strapi.plugin('users-permissions').service('jwt').verify(match[1]);
      } catch (_) {
        return ctx.unauthorized('Sessão inválida.');
      }
      const userId = Number(decoded?.id);
      if (!Number.isSafeInteger(userId) || userId <= 0) return ctx.unauthorized('Sessão inválida.');
      const user = await strapi.entityService.findOne('plugin::users-permissions.user', userId, {
        populate: ['loja'],
      });
      if (!user || user.blocked) return ctx.unauthorized('Usuário sem acesso.');
      // Consulta do próprio cliente. O query parameter `user` jamais concede acesso a terceiros.
      const records = await strapi.entityService.findMany('api::extrato.extrato', {
        filters: { user: { id: userId } },
        populate: ['loja', 'user', 'itens'],
        sort: { createdAt: 'desc' },
        limit: 100,
      });
      return records
        .filter((record) => Number(record.user?.id) === userId)
        .map((record) => transformObjectKeys(record));
    } catch (_) {
      return ctx.internalServerError('Falha ao consultar extratos.');
    }
  },
  async findOne(ctx) {
    try {
      const authorization = String(ctx.request.header.authorization || '');
      const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
      if (!match) return ctx.unauthorized('Autenticação obrigatória.');
      let decoded;
      try {
        decoded = await strapi.plugin('users-permissions').service('jwt').verify(match[1]);
      } catch (_) { return ctx.unauthorized('Sessão inválida.'); }
      const userId = Number(decoded?.id);
      if (!Number.isSafeInteger(userId) || userId <= 0) return ctx.unauthorized('Sessão inválida.');
      const user = await strapi.entityService.findOne('plugin::users-permissions.user', userId);
      if (!user || user.blocked) return ctx.unauthorized('Usuário sem acesso.');
      const record = await strapi.entityService.findOne('api::extrato.extrato', ctx.params.id, {
        populate: ['loja', 'user', 'itens'],
      });
      if (!record || Number(record.user?.id) !== userId) return ctx.notFound('Extrato não encontrado.');
      return transformObjectKeys(record);
    } catch (_) { return ctx.internalServerError('Falha ao consultar extrato.'); }
  },
  async create(ctx) {
    try {
      const body = ctx.request.body.data;

      let itens_id = [];

      await Promise.all(
        body.itens.produtos.map(async (item) => {
          const produto = await strapi.db
            .query("api::produto-avulso.produto-avulso")
            .create({ data: { nome: item.produto } });
          const data = await strapi.db.query("api::item.item").create({
            data: {
              produto_avulso: produto.id,
              quantidade: item.quantidade,
              valor: item.valor,
            },
          });
          itens_id.push(data.id);
        })
      );
      const data = await strapi.service("api::extrato.extrato").create({
        valor: body.valor,
        user: body.user,
        loja: body.loja,
        pagamento_realizado: body.pagamento_realizado,
        itens: itens_id,
      });

      ctx.body = data;
    } catch (err) {
      ctx.throw(500, err);
    }
  },
}));
