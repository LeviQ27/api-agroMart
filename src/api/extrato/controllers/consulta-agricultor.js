'use strict';

/** Endpoints exclusivos da HU02. O controller legado de extrato não é alterado. */
const respond = (ctx, error) => {
  ctx.status = [400, 401, 403, 404].includes(error.status) ? error.status : 500;
  ctx.body = { error: { message: ctx.status === 500 ? 'Falha ao consultar registros.' : error.message } };
};

const run = async (ctx, operation) => {
  try {
    const service = strapi.service('api::extrato.consulta-agricultor');
    const { lojaId } = await service.authenticatedFarmer(ctx);
    const result = await operation(service, lojaId);
    ctx.status = 200;
    ctx.body = { data: result };
  } catch (error) {
    respond(ctx, error);
  }
};

module.exports = {
  async find(ctx) {
    return run(ctx, (service, lojaId) => service.listForFarmer(lojaId));
  },
  async findOne(ctx) {
    return run(ctx, (service, lojaId) => service.oneForFarmer(lojaId, ctx.params.id));
  },
};
