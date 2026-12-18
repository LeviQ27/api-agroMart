"use strict";

const { getAuthenticatedUser } = require('../../pedido/services/autenticacao');
const { listMine, getMine } = require('../services/consulta-cobrancas');
const { enviarComprovante } = require('../services/comprovante');

const respond = (ctx, error) => {
  const status = Number(error.status);
  ctx.status = [400, 401, 403, 404].includes(status) ? status : 500;
  ctx.body = { error: { message: ctx.status === 500 ? 'Não foi possível consultar suas cobranças.' : error.message } };
};

const run = async (ctx, action) => {
  try {
    const user = await getAuthenticatedUser(ctx, strapi);
    if (!user) {
      ctx.status = 401;
      ctx.body = { error: { message: 'Autenticação obrigatória.' } };
      return;
    }
    ctx.status = 200;
    ctx.body = { data: await action(user.id) };
  } catch (error) {
    respond(ctx, error);
  }
};

module.exports = {
  async findMine(ctx) { return run(ctx, userId => listMine(strapi, userId)); },
  async findOneMine(ctx) { return run(ctx, userId => getMine(strapi, userId, ctx.params.id)); },
  async uploadReceipt(ctx) {
    try {
      const user = await getAuthenticatedUser(ctx, strapi);
      if (!user) { ctx.status = 401; ctx.body = { error: { message: 'Autenticação obrigatória.' } }; return; }
      const data = await enviarComprovante(strapi, user.id, ctx.params.id, ctx.request?.files);
      ctx.status = 200; ctx.body = { data };
    } catch (error) {
      const status = Number(error.status);
      ctx.status = [400,401,403,404,409].includes(status) ? status : 500;
      ctx.body = { error: { message: ctx.status === 500 ? 'Não foi possível enviar o comprovante.' : error.message } };
    }
  },
};
