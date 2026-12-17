'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { getPixForPedido } = require('../../src/api/pagamento/services/consulta-pix');
const routes = require('../../src/api/pedido/routes/pedido');

const pedido = { id: 42, cliente: { id: 7 }, valor_total: '35.90', codigo: 'PED-42' };
const pagamento = { id: 88, pedido: 42, consumidor: { id: 7 }, valor: '35.90', status: 'PENDENTE',
  pix_copia_cola: '0002012630PIX-PAYLOAD', nome_recebedor: 'AGROMART', chave_pix: 'pix@example.org',
  referencia_pedido: 'PED-42', txid: 'AGRO123' };
const strapiFor = (override = {}) => ({ entityService: {
  findOne: async () => override.order === undefined ? pedido : override.order,
  findMany: async () => override.payments === undefined ? [pagamento] : override.payments,
}});

test('consulta devolve apenas dados financeiros necessários da cobrança', async () => {
  const result = await getPixForPedido(strapiFor(), 42, 7);
  assert.equal(result.id, 88);
  assert.equal(result.valor, 35.9);
  assert.equal(result.pix_copia_cola, pagamento.pix_copia_cola);
  assert.equal(result.referencia_pedido, 'PED-42');
  assert.equal('consumidor' in result, false);
});
test('pedido de outro cliente retorna 404 sem revelar cobrança', async () => {
  await assert.rejects(getPixForPedido(strapiFor(), 42, 9), { status: 404 });
});
test('pedido inexistente retorna 404', async () => {
  await assert.rejects(getPixForPedido(strapiFor({ order: null }), 42, 7), { status: 404 });
});
test('identificador inválido ou sessão inválida é rejeitado', async () => {
  await assert.rejects(getPixForPedido(strapiFor(), '1x', 7), { status: 400 });
  await assert.rejects(getPixForPedido(strapiFor(), 42, null), { status: 401 });
});
test('pagamento divergente de valor bloqueia apresentação', async () => {
  await assert.rejects(getPixForPedido(strapiFor({ payments: [{ ...pagamento, valor: 999 }] }), 42, 7), { status: 409 });
});
test('pagamento de terceiro é negado mesmo que o provedor ignore filtros', async () => {
  await assert.rejects(getPixForPedido(strapiFor({ payments: [{ ...pagamento, consumidor: { id: 9 } }] }), 42, 7), { status: 404 });
});
test('múltiplos pagamentos vinculados ao mesmo pedido são bloqueados', async () => {
  await assert.rejects(getPixForPedido(strapiFor({ payments: [pagamento, { ...pagamento, id: 90 }] }), 42, 7), { status: 409 });
});
test('cobrança sem Pix não pode ser apresentada', async () => {
  await assert.rejects(getPixForPedido(strapiFor({ payments: [{ ...pagamento, pix_copia_cola: '' }] }), 42, 7), { status: 409 });
});
test('endpoint GET privado está publicado e não há listagem geral antecipada', () => {
  assert.ok(routes.routes.some(route => route.path === '/pedidos/:id/pix' && route.method === 'GET'));
  assert.equal(routes.routes.some(route => route.path === '/pagamentos/me'), false);
});
