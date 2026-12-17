"use strict";

// HU07: consulta autenticada e sem parâmetros de titularidade fornecidos pelo cliente.
const PAGAMENTO = 'api::pagamento.pagamento';
const fail = (message, status) => Object.assign(new Error(message), { status });
const relationId = value => Number(value?.id ?? value?.data?.id ?? value?.data?.attributes?.id ?? value);
const validId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const safeStatus = value => String(value || 'PENDENTE').toUpperCase();

const paymentDTO = row => ({
  id: Number(row.id),
  pedido_id: relationId(row.pedido),
  referencia_pedido: String(row.referencia_pedido || ''),
  valor: Number(row.valor),
  status: safeStatus(row.status),
  tipo: 'PIX',
  created_at: String(row.createdAt || row.created_at || ''),
  updated_at: String(row.updatedAt || row.updated_at || ''),
  nome_recebedor: String(row.nome_recebedor || ''),
});

const listMine = async (strapi, userId) => {
  if (!validId(userId)) throw fail('Autenticação obrigatória.', 401);
  const rows = await strapi.entityService.findMany(PAGAMENTO, {
    filters: { consumidor: { id: Number(userId) } },
    populate: ['consumidor', 'pedido'],
    sort: { createdAt: 'desc' },
    limit: 200,
  });
  // Defense-in-depth: nunca confiar somente no filtro do repositório.
  return (Array.isArray(rows) ? rows : [])
    .filter(row => validId(row?.id) && relationId(row.consumidor) === Number(userId))
    .map(paymentDTO);
};

const getMine = async (strapi, userId, paymentId) => {
  if (!validId(userId)) throw fail('Autenticação obrigatória.', 401);
  if (!validId(paymentId)) throw fail('Identificador da cobrança inválido.', 400);
  const row = await strapi.entityService.findOne(PAGAMENTO, Number(paymentId), {
    populate: ['consumidor', 'pedido'],
  });
  // Não revelar se um pagamento de terceiro existe.
  if (!row || relationId(row.consumidor) !== Number(userId)) throw fail('Cobrança não encontrada.', 404);
  return paymentDTO(row);
};

module.exports = { listMine, getMine };
