"use strict";

const PEDIDO = 'api::pedido.pedido';
const PAGAMENTO = 'api::pagamento.pagamento';
const fail = (message, status) => Object.assign(new Error(message), { status });
const idOf = value => Number(value?.id ?? value?.data?.id ?? value?.data?.attributes?.id ?? value);

const getPixForPedido = async (strapi, pedidoId, clienteId) => {
  const id = Number(pedidoId);
  const userId = Number(clienteId);
  if (!Number.isSafeInteger(id) || id <= 0) throw fail('Identificador de pedido inválido.', 400);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw fail('Autenticação obrigatória.', 401);

  const pedido = await strapi.entityService.findOne(PEDIDO, id, { populate: ['cliente'] });
  // Evita confirmar a existência de pedidos de terceiros.
  if (!pedido || idOf(pedido.cliente) !== userId) throw fail('Pedido não encontrado.', 404);
  const pagamentos = await strapi.entityService.findMany(PAGAMENTO, {
    filters: { pedido: { id }, consumidor: { id: userId } },
    limit: 2,
    populate: ['consumidor'],
  });
  const pagamento = pagamentos.find(row => idOf(row.consumidor) === userId);
  if (!pagamento) throw fail('Cobrança Pix não encontrada para este pedido.', 404);
  if (pagamentos.length > 1) throw fail('Foram encontradas múltiplas cobranças para este pedido.', 409);
  const valorPedido = Math.round(Number(pedido.valor_total) * 100);
  const valorCobranca = Math.round(Number(pagamento.valor) * 100);
  if (!Number.isSafeInteger(valorPedido) || valorPedido <= 0 || valorPedido !== valorCobranca)
    throw fail('Valor da cobrança difere do pedido. Entre em contato com o suporte.', 409);
  if (!pagamento.pix_copia_cola || !pagamento.nome_recebedor)
    throw fail('Dados Pix ainda não disponíveis.', 409);

  return {
    id: pagamento.id,
    pedido_id: id,
    referencia_pedido: String(pagamento.referencia_pedido || pedido.codigo || `PED-${id}`),
    valor: Number(pagamento.valor),
    status: String(pagamento.status || 'PENDENTE'),
    pix_copia_cola: String(pagamento.pix_copia_cola),
    chave_pix: String(pagamento.chave_pix || ''),
    nome_recebedor: String(pagamento.nome_recebedor),
    txid: String(pagamento.txid || ''),
  };
};

module.exports = { getPixForPedido };
