"use strict";

const { getId } = require('./consulta-agricultor');
// Expor somente campos necessários ao histórico; nunca popular usuário,
// endereço, contatos, e-mail ou campos internos de pagamento.
const toPrivateExtrato = row => ({
  id: row.id,
  loja: row.loja ? { id: getId(row.loja), nome: String(row.loja.nome || '') } : null,
  entregue: Boolean(row.entregue),
  pagamento_realizado: Boolean(row.pagamento_realizado),
  tipo_de_entrega: row.tipo_de_entrega || null,
  createdAt: row.createdAt || null,
  itens: (Array.isArray(row.itens) ? row.itens : []).map(i => ({
    id: i.id, quantidade: i.quantidade, valor: i.valor,
  })),
});
module.exports = { toPrivateExtrato };
