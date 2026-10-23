'use strict';

const { createCoreController } = require('@strapi/strapi').factories;
const getBearerToken = (ctx) => {
  const authorization = ctx.request.header.authorization || ctx.request.header.Authorization || '';
  return authorization.startsWith('Bearer ') ? authorization.replace('Bearer ', '').trim() : null;
};
const getBodyData = (ctx) => ctx.request.body?.data || ctx.request.body || {};
const compact = (data) => { Object.keys(data).forEach(key => data[key] === undefined && delete data[key]); return data; };
const getRelationId = (relation) => {
  if (!relation) return undefined;
  if (typeof relation === 'number' || typeof relation === 'string') return Number(relation);
  if (relation.id) return Number(relation.id);
  if (relation.data?.id) return Number(relation.data.id);
  return undefined;
};
const getUser = async (ctx) => {
  let id = ctx.state?.user?.id;
  if (!id) {
    const token = getBearerToken(ctx);
    if (!token) return null;
    const decoded = await strapi.plugin('users-permissions').service('jwt').verify(token);
    id = decoded?.id;
  }
  if (!id) return null;
  const user = await strapi.entityService.findOne('plugin::users-permissions.user', id, { populate: ['role', 'loja'] });
  if (user && !user.loja?.id) {
    const lojas = await strapi.entityService.findMany('api::loja.loja', { filters: { agricultor: { id } }, publicationState: 'preview', limit: 1 });
    if (lojas?.[0]) user.loja = lojas[0];
  }
  return user;
};
const populate = { imagem: true, loja: true };
const checkComposition = async (ctx, data, lojaId) => {
  if (data.composicao === undefined) return true;
  if (!Array.isArray(data.composicao)) { ctx.badRequest('Composição deve ser uma lista.'); return false; }
  for (const entry of data.composicao) {
    const produtoId = Number(entry.produtoId);
    const quantidade = Number(entry.quantidade);
    if (!Number.isInteger(produtoId) || !Number.isFinite(quantidade) || quantidade <= 0) { ctx.badRequest('Produto ou quantidade inválida.'); return false; }
    const product = await strapi.entityService.findOne('api::produto-avulso.produto-avulso', produtoId, { populate: ['loja'] });
    if (!product || Number(product.loja?.id) !== Number(lojaId)) { ctx.badRequest('Produto da cesta não pertence à loja.'); return false; }
  }
  return true;
};
const calculateBasket = async (data, lojaId) => {
  if (!Array.isArray(data.composicao) || data.composicao.length === 0) return null;
  let cents = 0;
  for (const item of data.composicao) {
    const product = await strapi.entityService.findOne('api::produto-avulso.produto-avulso', Number(item.produtoId), { populate: ['loja'] });
    if (!product || Number(product.loja?.id) !== Number(lojaId)) throw new Error('Produto inválido ou não pertence à loja.');
    cents += Math.round(Number(product.valor) * Number(item.quantidade) * 100);
  }
  return Math.round(cents) / 100;
};
// Recalcula os planos que incluem uma cesta alterada. Cobranças já emitidas
// e valores contratados de assinaturas permanecem inalterados.
const refreshPlansForBasket = async cestaId => {
  const plans = await strapi.entityService.findMany('api::plano.plano', {
    filters: { cestas: { id: cestaId } }, populate: ['cestas'], publicationState: 'preview', limit: -1,
  });
  for (const plan of plans) {
    let original = 0;
    for (const basket of plan.cestas || []) original += Number(basket.valor || 0);
    const percent = Math.max(0, Math.min(100, Number(plan.desconto_percentual || 0)));
    const money = value => Math.round((value + Number.EPSILON) * 100) / 100;
    const valorOriginal = money(original);
    const economia = money(valorOriginal * percent / 100);
    await strapi.entityService.update('api::plano.plano', plan.id, {
      data: { valor_original: valorOriginal, valor_economizado: economia, valor: money(valorOriginal - economia) },
    });
  }
};
const belongsToUser = async (user, lojaId) => {
  if (!lojaId) return false;
  const loja = await strapi.entityService.findOne('api::loja.loja', lojaId, { populate: ['agricultor'] });
  return Number(loja?.agricultor?.id) === Number(user?.id);
};


module.exports = createCoreController('api::cesta.cesta', ({ strapi }) => ({
  async find(ctx) {
    const cestas = await strapi.entityService.findMany('api::cesta.cesta', {
      filters: ctx.query?.filters || {},
      publicationState: ctx.query?.publicationState || 'live',
      populate,
      sort: { createdAt: 'desc' },
    });
    ctx.body = { data: cestas };
  },
  async findOne(ctx) {
    const cesta = await strapi.entityService.findOne('api::cesta.cesta', ctx.params.id, { publicationState: 'preview', populate });
    if (!cesta) return ctx.notFound('Cesta não encontrada.');
    ctx.body = { data: cesta };
  },
  async create(ctx) {
    const user = await getUser(ctx);
    if (!user) return ctx.unauthorized('Autenticação obrigatória.');
    const data = getBodyData(ctx);
    const loja = getRelationId(data.loja) || getRelationId(user.loja);
    if (!(await belongsToUser(user, loja))) return ctx.forbidden('Loja não autorizada.');
    if (!(await checkComposition(ctx, data, loja))) return;
    if (!Array.isArray(data.composicao) || !data.composicao.length) return ctx.badRequest('Inclua produtos na cesta.');
    data.valor = await calculateBasket(data, loja);
    const cesta = await strapi.entityService.create('api::cesta.cesta', {
      data: compact({ ...data, loja, publishedAt: data.publishedAt || new Date().toISOString() }),
      populate,
    });
    ctx.body = { data: cesta };
  },
  async update(ctx) {
    const user = await getUser(ctx);
    if (!user) return ctx.unauthorized('Autenticação obrigatória.');
    const data = getBodyData(ctx);
    const previous = await strapi.entityService.findOne('api::cesta.cesta', ctx.params.id, { populate: ['loja'] });
    if (!previous || !(await belongsToUser(user, getRelationId(previous.loja)))) return ctx.forbidden('Cesta não autorizada.');
    if (data.loja && getRelationId(data.loja) !== getRelationId(previous.loja)) return ctx.badRequest('Não é permitido transferir a cesta de loja.');
    if (!(await checkComposition(ctx, data, getRelationId(previous.loja)))) return;
    const composition = data.composicao !== undefined ? data.composicao : previous.composicao;
    if (!Array.isArray(composition) || !composition.length) return ctx.badRequest('Inclua produtos na cesta.');
    data.valor = await calculateBasket({ composicao: composition }, getRelationId(previous.loja));
    const cesta = await strapi.entityService.update('api::cesta.cesta', ctx.params.id, {
      data: compact({ ...data, publishedAt: data.publishedAt || new Date().toISOString() }),
      populate,
    });
    await refreshPlansForBasket(cesta.id);
    ctx.body = { data: cesta };
  },
  async delete(ctx) {
    const user = await getUser(ctx);
    if (!user) return ctx.unauthorized('Autenticação obrigatória.');
    const previous = await strapi.entityService.findOne('api::cesta.cesta', ctx.params.id, { populate: ['loja'] });
    if (!previous || !(await belongsToUser(user, getRelationId(previous.loja)))) return ctx.forbidden('Cesta não autorizada.');
    const plans = await strapi.entityService.findMany('api::plano.plano', { filters: { cestas: { id: ctx.params.id } }, limit: 1 });
    if (plans.length) return ctx.badRequest('Remova a cesta dos planos antes de excluí-la.');
    const cesta = await strapi.entityService.delete('api::cesta.cesta', ctx.params.id);
    ctx.body = { data: cesta };
  },
}));
