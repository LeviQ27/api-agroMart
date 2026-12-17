'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const extrato = require('../../src/api/extrato/controllers/extrato');
const routes = require('../../src/api/extrato/routes/extrato').routes;
const { toPrivateExtrato } = require('../../src/api/extrato/services/privacidade');
const pedidoService = require('../../src/api/pedido/services/pedido');

const user = { id: 5, blocked: false };
const rows = [
  { id: 10, user: { id: 5, email: 'private@example.com' }, loja: { id: 9, nome: 'Loja', cnpj: 'confidencial' }, itens: [{ id: 1, quantidade: 2, valor: 15, segredo: 'n/a' }], pagamento_realizado: false },
  { id: 11, user: { id: 6, email: 'other@example.com' }, loja: { id: 7, nome: 'Outra' }, itens: [] },
];
const fakeStrapi = () => ({
  plugin: () => ({ service: () => ({ verify: async token => token === 'ok' ? { id: 5 } : Promise.reject(new Error('token')) }) }),
  entityService: {
    findOne: async (uid, id) => uid.startsWith('plugin::') ? user : rows.find(row => row.id === Number(id)),
    findMany: async () => rows, // simula provider que ignora filtro de titularidade
  },
});
const context = (token, id) => ({
  request: { header: token ? { authorization: `Bearer ${token}` } : {} },
  params: { id }, query: { filters: { user: { id: 6 } } },
  unauthorized(msg) { this.status = 401; this.body = { error: msg }; },
  notFound(msg) { this.status = 404; this.body = { error: msg }; },
  badRequest(msg) { this.status = 400; this.body = { error: msg }; },
  internalServerError(msg) { this.status = 500; this.body = { error: msg }; },
});

test('rotas legadas permitem somente GET (sem POST/PUT/DELETE)', () => {
  assert.deepEqual(routes.map(r => r.method), ['GET', 'GET']);
});
test('extrato sem token é negado', async () => {
  global.strapi = fakeStrapi(); const ctx = context(); await extrato.find(ctx);
  assert.equal(ctx.status, 401);
});
test('extrato lista somente usuário autenticado mesmo quando filtro é ignorado', async () => {
  global.strapi = fakeStrapi(); const ctx = context('ok'); await extrato.find(ctx);
  assert.deepEqual(ctx.body.data.map(r => r.id), [10]);
});
test('extrato individual não revela registro alheio', async () => {
  global.strapi = fakeStrapi(); const ctx = context('ok', 11); await extrato.findOne(ctx);
  assert.equal(ctx.status, 404);
});
test('extrato omite usuário e dados sensíveis da loja', () => {
  const result = toPrivateExtrato(rows[0]);
  assert.equal(result.user, undefined);
  assert.equal(result.loja.cnpj, undefined);
  assert.equal(result.itens[0].segredo, undefined);
});
test('pedidos filtra novamente titularidade e retorna somente campos permitidos', async () => {
  const strapi = { entityService: { findMany: async () => [
    { id: 1, cliente: { id: 5, email: 'private' }, codigo: 'X', valor_total: 4, status: 'PAGO', loja: { id: 9, nome: 'Loja', cnpj: 'interno' }, itens: [] },
    { id: 2, cliente: { id: 6 }, codigo: 'Y', valor_total: 3, loja: { id: 7 }, itens: [] },
  ] } };
  const res = await pedidoService({ strapi }).findMine(5);
  assert.deepEqual(res.map(x => x.id), [1]);
  assert.equal(res[0].cliente, undefined);
  assert.equal(res[0].loja.cnpj, undefined);
});
