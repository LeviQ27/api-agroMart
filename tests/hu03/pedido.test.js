'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const createService = require('../../src/api/pedido/services/pedido');
const { getAuthenticatedUser } = require('../../src/api/pedido/services/autenticacao');

const mockStrapi = () => {
  const calls = [];
  const db = {
    'api::loja.loja': { id: 9, nome: 'Loja', publishedAt: '2026-01-01', chave_pix: 'pix@loja.test', nome_recebedor_pix: 'AgroMart', cidade_recebedor_pix: 'Brasilia' },
    'api::produto-avulso.produto-avulso': { id: 8, nome: 'Tomate', valor: 3.25, quantidade: 7, publishedAt: '2026-01-01', loja: { id: 9 } },
    'api::cesta.cesta': { id: 10, valor: 20, quantidade: 5, publishedAt: '2026-01-01', loja: { id: 9 } },
    'api::plano.plano': { id: 12, nome: 'Plano', valor: 40, quantidade: 8, publishedAt: '2026-01-01', lojas: [{ id: 9 }] },
    'plugin::users-permissions.user': { id: 5, blocked: false, endereco: { id: 44 } },
  };
  const strapi = {
    entityService: {
      findOne: async (uid, id) => db[uid]?.id === Number(id) ? db[uid] : null,
      create: async (uid, args) => { calls.push({ uid, ...args }); return { id: 70, ...args.data }; },
      findMany: async (uid, args) => { calls.push({ uid, ...args }); return []; },
    },
    plugin: () => ({ service: () => ({ verify: async (token) => token === 'ok' ? { id: 5 } : Promise.reject(new Error('bad token')) }) }),
  };
  return { strapi, calls, db };
};

test('pedidos persistidos com usuario autenticado e total calculado no servidor', async () => {
  const { strapi, calls } = mockStrapi();
  const result = await createService({ strapi }).createPedido({ loja: 9, cliente: 888, valor_total: 1, itens: [{ id: 8, tipo: 'produto', quantidade: 2, valor_unitario: 0.01 }] }, { id: 5, endereco: { id: 44 } });
  assert.equal(result.cliente, 5);
  assert.equal(result.valor_total, 6.5);
  assert.equal(result.itens[0].valor_unitario, 3.25);
  assert.equal(result.status, 'AGUARDANDO_PAGAMENTO');
  assert.equal(result.endereco_entrega, 44);
  assert.equal(calls.filter(c => c.uid === 'api::pedido.pedido' && c.data).length, 1);
  assert.equal(calls.filter(c => c.uid === 'api::pagamento.pagamento' && c.data).length, 1);
});

test('rejeita item de outra loja', async () => {
  const { strapi } = mockStrapi();
  await assert.rejects(createService({ strapi }).createPedido({ loja: 9, itens: [{ id: 7, tipo: 'produto', quantidade: 1 }] }, { id: 5 }), /Item indisponível/);
});

test('rejeita quantidade superior ao estoque', async () => {
  const { strapi, calls } = mockStrapi();
  await assert.rejects(createService({ strapi }).createPedido({ loja: 9, itens: [{ id: 8, tipo: 'produto', quantidade: 8 }] }, { id: 5 }), /Estoque insuficiente/);
  assert.equal(calls.length, 0);
});

test('rejeita carrinho vazio e quantidade fracionada', async () => {
  const { strapi } = mockStrapi();
  const svc = createService({ strapi });
  await assert.rejects(svc.createPedido({ loja: 9, itens: [] }, { id: 5 }), /pelo menos um item/);
  await assert.rejects(svc.createPedido({ loja: 9, itens: [{ id: 8, tipo: 'produto', quantidade: 1.5 }] }, { id: 5 }), /quantidade inválida/);
});

test('rejeita plano de loja não vinculada', async () => {
  const { strapi, db } = mockStrapi();
  db['api::plano.plano'].lojas = [{ id: 11 }];
  await assert.rejects(createService({ strapi }).createPedido({ loja: 9, itens: [{ id: 12, tipo: 'plano', quantidade: 1 }] }, { id: 5 }), /não pertence à loja/);
});

test('consulta de pedidos é limitada à titularidade', async () => {
  const { strapi, calls } = mockStrapi();
  await createService({ strapi }).findMine(5);
  assert.deepEqual(calls[0].filters, { cliente: { id: 5 } });
});

test('sessão ausente, inválida e conta bloqueada não autenticam', async () => {
  const { strapi, db } = mockStrapi();
  assert.equal(await getAuthenticatedUser({ request: { header: {} } }, strapi), null);
  assert.equal(await getAuthenticatedUser({ request: { header: { authorization: 'Bearer nope' } } }, strapi), null);
  db['plugin::users-permissions.user'].blocked = true;
  assert.equal(await getAuthenticatedUser({ request: { header: { authorization: 'Bearer ok' } } }, strapi), null);
});

test('sessão válida recupera identidade sem usar id do corpo', async () => {
  const { strapi } = mockStrapi();
  assert.equal((await getAuthenticatedUser({ request: { header: { authorization: 'Bearer ok' } } }, strapi)).id, 5);
});
