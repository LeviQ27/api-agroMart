'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const makeService = require('../../src/api/extrato/services/consulta-agricultor');
const controller = require('../../src/api/extrato/controllers/consulta-agricultor');

const entries = [
  { id: 1, loja: { id: 10 }, user: { id: 101 }, itens: [{ id: 5, quantidade: 2, valor: 7 }], pagamento_realizado: true },
  { id: 2, loja: { id: 20 }, user: { id: 102 }, itens: [], pagamento_realizado: false },
];
const fakeStrapi = ({ jwtId = 1, blocked = false, lojaId = 10, role = 'Agricultor' } = {}) => ({
  plugin: () => ({ service: () => ({ verify: async () => ({ id: jwtId }) }) }),
  entityService: {
    findOne: async (uid, id) => uid.includes('users-permissions')
      ? { id, blocked, loja: lojaId ? { id: lojaId } : null, role: { name: role } }
      : entries.find(row => row.id === Number(id)),
    // Simula um provedor que desconsidera o filtro: o serviço precisa filtrar novamente.
    findMany: async () => entries,
  },
});
const ctx = (token) => ({ request: { header: token ? { authorization: `Bearer ${token}` } : {} }, params: {}, status: 0 });

test('exige credencial JWT', async () => {
  const service = makeService({ strapi: fakeStrapi() });
  await assert.rejects(service.authenticatedFarmer(ctx()), { status: 401 });
});
test('nega usuário bloqueado ou sem loja', async () => {
  await assert.rejects(makeService({ strapi: fakeStrapi({ blocked: true }) }).authenticatedFarmer(ctx('ok')), { status: 401 });
  await assert.rejects(makeService({ strapi: fakeStrapi({ lojaId: null }) }).authenticatedFarmer(ctx('ok')), { status: 403 });
});
test('nega perfil de cliente', async () => {
  await assert.rejects(makeService({ strapi: fakeStrapi({ role: 'Authenticated' }) }).authenticatedFarmer(ctx('ok')), { status: 403 });
});
test('lista somente registros da própria loja e retira dados privados', async () => {
  const service = makeService({ strapi: fakeStrapi() });
  const owner = await service.authenticatedFarmer(ctx('ok'));
  const rows = await service.listForFarmer(owner.lojaId);
  assert.deepEqual(rows.map(row => row.id), [1]);
  assert.equal(rows[0].cliente_id, 101);
  assert.equal(Object.hasOwn(rows[0], 'user'), false);
});
test('consulta individual da loja alheia retorna 404', async () => {
  const service = makeService({ strapi: fakeStrapi() });
  await assert.rejects(service.oneForFarmer(10, 2), { status: 404 });
  await assert.rejects(service.oneForFarmer(10, 'abc'), { status: 400 });
});
test('controller retorna 401 sem token e não consulta registros', async () => {
  global.strapi = { service: () => makeService({ strapi: fakeStrapi() }) };
  const request = ctx();
  await controller.find(request);
  assert.equal(request.status, 401);
});
