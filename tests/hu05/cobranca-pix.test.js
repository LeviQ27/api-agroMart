'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const chargeFactory = require('../../src/api/pagamento/services/pagamento');
const pedidoFactory = require('../../src/api/pedido/services/pedido');
const { makePix, pixConfig, crc16 } = chargeFactory._test;

const loja = { id: 9, nome: 'Loja', publishedAt: '2026-01-01', chave_pix: 'pix@loja.test', nome_recebedor_pix: 'AgroMart', cidade_recebedor_pix: 'Brasilia' };
const produto = { id: 8, nome: 'Tomate', valor: 3.25, quantidade: 7, loja: { id: 9 }, publishedAt: '2026-01-01' };
function mock({ paymentFailure = false, rollbackFailure = false, missingPix = false } = {}) {
  const calls = [];
  const pagamentos = [];
  const store = { ...loja };
  if (missingPix) delete store.chave_pix;
  const strapi = {
    entityService: {
      findOne: async (uid, id) => ({ 'api::loja.loja': store, 'api::produto-avulso.produto-avulso': produto })[uid] || null,
      findMany: async (uid, args) => {
        calls.push({ operation: 'findMany', uid, args });
        return uid === 'api::pagamento.pagamento' ? pagamentos.filter(p => p.pedido === args.filters.pedido.id) : [];
      },
      create: async (uid, args) => {
        calls.push({ operation: 'create', uid, args });
        if (uid === 'api::pagamento.pagamento' && paymentFailure) throw new Error('erro ao persistir cobrança');
        const item = { id: uid === 'api::pedido.pedido' ? 70 : 91, ...args.data };
        if (uid === 'api::pagamento.pagamento') pagamentos.push(item);
        return item;
      },
      delete: async (uid, id) => {
        calls.push({ operation: 'delete', uid, id });
        if (rollbackFailure) throw new Error('erro ao reverter');
      },
    },
    log: { error() {} },
  };
  return { strapi, calls, pagamentos, store };
}
const pedidoInput = { loja: 9, cliente: 9999, valor_total: 0.01, itens: [{ id: 8, tipo: 'produto', quantidade: 2 }] };

test('criação do pedido gera cobrança vinculada ao cliente, loja e valor calculado no servidor', async () => {
  const { strapi, calls } = mock();
  const result = await pedidoFactory({ strapi }).createPedido(pedidoInput, { id: 5 });
  const payment = calls.find(c => c.operation === 'create' && c.uid === 'api::pagamento.pagamento').args.data;
  assert.equal(result.id, 70);
  assert.equal(payment.pedido, 70);
  assert.equal(payment.consumidor, 5);
  assert.equal(payment.loja, 9);
  assert.equal(payment.valor, 6.5);
  assert.equal(payment.status, 'PENDENTE');
  assert.equal(payment.tipo, 'PIX');
  assert.equal(payment.referencia_pedido, result.codigo);
  assert.match(payment.pix_copia_cola, /^000201/);
  assert.match(payment.pix_copia_cola, /6304[0-9A-F]{4}$/);
});

test('CRC do BR Code é calculado sobre o payload completo e valor formatado com centavos', () => {
  const code = makePix(pixConfig(loja), 6.5, 'AGRO123');
  assert.ok(code.includes('54046.50'));
  const withoutChecksum = code.slice(0, -4);
  assert.equal(code.slice(-4), crc16(withoutChecksum));
  assert.ok(code.includes('BR.GOV.BCB.PIX') === false); // GUI conserva a forma br.gov.bcb.pix
  assert.ok(code.includes('br.gov.bcb.pix'));
});

test('configuração Pix inválida impede persistência de pedido', async () => {
  const { strapi, calls } = mock({ missingPix: true });
  await assert.rejects(pedidoFactory({ strapi }).createPedido(pedidoInput, { id: 5 }), /Configure uma chave Pix/);
  assert.equal(calls.filter(c => c.operation === 'create').length, 0);
});

test('erro ao criar cobrança reverte o pedido recém-criado', async () => {
  const { strapi, calls } = mock({ paymentFailure: true });
  await assert.rejects(pedidoFactory({ strapi }).createPedido(pedidoInput, { id: 5 }), /erro ao persistir cobrança/);
  assert.ok(calls.some(c => c.operation === 'delete' && c.uid === 'api::pedido.pedido' && c.id === 70));
});

test('falha na reversão é explicitamente sinalizada', async () => {
  const { strapi } = mock({ paymentFailure: true, rollbackFailure: true });
  await assert.rejects(pedidoFactory({ strapi }).createPedido(pedidoInput, { id: 5 }), /Falha ao emitir cobrança e ao reverter/);
});

test('repetir emissão para mesmo pedido recupera cobrança existente', async () => {
  const { strapi, calls, pagamentos } = mock();
  const svc = chargeFactory({ strapi });
  const order = { id: 70, codigo: 'PED-70', valor_total: 10 };
  const first = await svc.createForPedido(order, loja, 5);
  const second = await svc.createForPedido(order, loja, 5);
  assert.equal(first.id, second.id);
  assert.equal(pagamentos.length, 1);
  assert.equal(calls.filter(c => c.operation === 'create' && c.uid === 'api::pagamento.pagamento').length, 1);
});

test('cobrança não aceita total inválido ou chave Pix ausente', () => {
  assert.throws(() => makePix(pixConfig(loja), -2, 'AGRO1'), /Valor da cobrança inválido/);
  assert.throws(() => pixConfig({ ...loja, chave_pix: '' }), /Configure uma chave Pix/);
});
