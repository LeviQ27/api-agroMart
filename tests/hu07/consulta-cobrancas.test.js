"use strict";
const test = require('node:test');
const assert = require('node:assert/strict');
const { listMine, getMine } = require('../../src/api/pagamento/services/consulta-cobrancas');
const routes = require('../../src/api/pagamento/routes/pagamento').routes;
const own = { id: 11, consumidor: { id: 8 }, pedido: { id: 20 }, valor: '23.50', status: 'PENDENTE', referencia_pedido: 'PED-20', nome_recebedor: 'Feira', chave_pix: 'private-key', pix_copia_cola: 'private', historico_status: [{ secret: 'hidden' }] };
const other = { ...own, id: 12, consumidor: { id: 9 } };
const db = rows => ({ entityService: { findMany: async () => rows, findOne: async () => rows[0] } });
test('consultas protegidas e envio de comprovante estão expostos, sem escrita direta de pagamentos', () => {
  assert.deepEqual(routes.map(r => [r.method, r.path]), [['GET', '/pagamentos/me'], ['GET', '/pagamentos/:id'], ['POST', '/pagamentos/:id/comprovante']]);
});
test('lista somente cobranças do cliente autenticado mesmo se backend ignorar filtro', async () => {
  const results = await listMine(db([own, other]), 8);
  assert.deepEqual(results.map(x => x.id), [11]);
});
test('listagem não vaza chave Pix, payload, informações internas ou consumidor', async () => {
  const [item] = await listMine(db([own]), 8);
  assert.equal(item.valor, 23.5);assert.equal(item.status, 'PENDENTE');assert.equal(item.pedido_id, 20);
  for (const k of ['consumidor','chave_pix','pix_copia_cola','historico_status']) assert.equal(Object.hasOwn(item,k), false);
});
test('listagem vazia retorna []', async () => assert.deepEqual(await listMine(db([]), 8), []));
test('sem sessão, listagem retorna 401', async () => assert.rejects(() => listMine(db([own]), null), { status: 401 }));
test('sem sessão, consulta individual retorna 401', async () => assert.rejects(() => getMine(db([own]), 0, 11), { status: 401 }));
test('identificador inválido retorna 400', async () => assert.rejects(() => getMine(db([own]), 8, '../11'), { status: 400 }));
test('não informa existência de cobrança de outro cliente', async () => assert.rejects(() => getMine(db([other]), 8, 12), { status: 404 }));
test('cobrança inexistente retorna 404', async () => assert.rejects(() => getMine({entityService:{findOne:async()=>null}}, 8, 12), { status: 404 }));
test('dono pode consultar detalhe e status sem dados privados', async () => {
  const item = await getMine(db([own]), 8, 11);
  assert.equal(item.id, 11);assert.equal(item.status, 'PENDENTE');assert.equal(item.pedido_id, 20);
  assert.equal(Object.hasOwn(item,'chave_pix'), false);
});
