'use strict';

const { createCoreController } = require('@strapi/strapi').factories;

const getBearerToken = (ctx) => {
  const authorization = ctx.request.header.authorization || ctx.request.header.Authorization || '';
  return authorization.startsWith('Bearer ') ? authorization.replace('Bearer ', '').trim() : null;
};
const getBodyData = (ctx) => ctx.request.body?.data || ctx.request.body || {};
const isBlank = (value) => value === undefined || value === null || value === '';
const compact = (data) => { Object.keys(data).forEach(key => isBlank(data[key]) && delete data[key]); return data; };
const toNumber = (value) => isBlank(value) ? undefined : Number(value);
const toStringOrUndefined = (value) => isBlank(value) ? undefined : String(value);
const buildProductPayload = (data, loja) => compact({
  nome: toStringOrUndefined(data.nome),
  descricao: toStringOrUndefined(data.descricao),
  valor: toNumber(data.valor),
  quantidade: toNumber(data.quantidade),
  unidade_medida: toStringOrUndefined(data.unidade_medida),
  imagem: getRelationId(data.imagem),
  loja,
  publishedAt: data.publishedAt || new Date().toISOString(),
});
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
// Quando o preço unitário muda, as cestas que utilizam o produto e os
// planos que incluem essas cestas devem refletir os preços atuais.
// Cobranças Pix já emitidas e ciclos de assinaturas contratados não são alterados.
const refreshDependentPrices = async (productId) => {
  const baskets = await strapi.entityService.findMany('api::cesta.cesta', {
    publicationState: 'preview', limit: -1,
  });
  const changedBaskets = [];
  for (const basket of baskets) {
    if (!Array.isArray(basket.composicao) || !basket.composicao.some(item => Number(item.produtoId) === Number(productId))) continue;
    let cents = 0;
    for (const item of basket.composicao) {
      const product = await strapi.entityService.findOne('api::produto-avulso.produto-avulso', Number(item.produtoId));
      if (!product) continue;
      cents += Math.round(Number(product.valor || 0) * Number(item.quantidade || 0) * 100);
    }
    await strapi.entityService.update('api::cesta.cesta', basket.id, {
      data: { valor: Math.round(cents) / 100 },
    });
    changedBaskets.push(basket.id);
  }
  if (!changedBaskets.length) return;
  const plans = await strapi.entityService.findMany('api::plano.plano', {
    filters: { cestas: { id: { $in: changedBaskets } } },
    populate: ['cestas'], publicationState: 'preview', limit: -1,
  });
  for (const plan of plans) {
    let original = 0;
    for (const basket of plan.cestas || []) {
      const current = await strapi.entityService.findOne('api::cesta.cesta', basket.id);
      original += Number(current?.valor || 0);
    }
    const pct = Math.max(0, Math.min(100, Number(plan.desconto_percentual || 0)));
    const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
    const originalRounded = round(original);
    const economia = round(originalRounded * pct / 100);
    await strapi.entityService.update('api::plano.plano', plan.id, {
      data: { valor: round(originalRounded - economia), valor_original: originalRounded, valor_economizado: economia },
    });
  }
};

module.exports = createCoreController('api::produto-avulso.produto-avulso', ({ strapi }) => ({
  async find(ctx) {
    const produtos = await strapi.entityService.findMany('api::produto-avulso.produto-avulso', {
      filters: ctx.query?.filters || {},
      publicationState: ctx.query?.publicationState || 'live',
      populate,
      sort: { createdAt: 'desc' },
    });
    ctx.body = { data: produtos };
  },
  async findOne(ctx) {
    const produto = await strapi.entityService.findOne('api::produto-avulso.produto-avulso', ctx.params.id, { publicationState: 'preview', populate });
    if (!produto) return ctx.notFound('Produto não encontrado.');
    ctx.body = { data: produto };
  },
  async create(ctx) {
    const user = await getUser(ctx);
    if (!user) return ctx.unauthorized('Autenticação obrigatória.');
    const data = getBodyData(ctx);
    const loja = getRelationId(data.loja) || getRelationId(user.loja);
    const produto = await strapi.entityService.create('api::produto-avulso.produto-avulso', {
      data: buildProductPayload(data, loja),
      populate,
    });
    ctx.body = { data: produto };
  },
  async update(ctx) {
    const user = await getUser(ctx);
    if (!user) return ctx.unauthorized('Autenticação obrigatória.');
    const previous = await strapi.entityService.findOne('api::produto-avulso.produto-avulso', ctx.params.id, { populate: ['loja'] });
    if (!previous) return ctx.notFound('Produto não encontrado.');
    const lojaId = getRelationId(previous.loja);
    const loja = await strapi.entityService.findOne('api::loja.loja', lojaId, { populate: ['agricultor'] });
    if (Number(loja?.agricultor?.id) !== Number(user.id)) return ctx.forbidden('Produto não pertence à sua loja.');
    const data = getBodyData(ctx);
    if (data.loja && getRelationId(data.loja) !== lojaId) return ctx.badRequest('Não é permitido transferir produto de loja.');
    const payload = buildProductPayload(data, lojaId);
    if (data.imagem === undefined || data.imagem === null) delete payload.imagem;
    const produto = await strapi.entityService.update('api::produto-avulso.produto-avulso', ctx.params.id, { data: payload, populate });
    if (data.valor !== undefined && Number(data.valor) !== Number(previous.valor)) {
      await refreshDependentPrices(produto.id);
    }
    ctx.body = { data: produto };
  },
  async delete(ctx) {
    const user = await getUser(ctx);
    if (!user) return ctx.unauthorized('Autenticação obrigatória.');
    const produto = await strapi.entityService.delete('api::produto-avulso.produto-avulso', ctx.params.id);
    ctx.body = { data: produto };
  },
}));
