"use strict";

const pagamentoService = require('../../pagamento/services/pagamento');

const ERROR = (message, status = 400) => Object.assign(new Error(message), { status });
const TYPES = {
  produto: { uid: 'api::produto-avulso.produto-avulso', label: 'produto' },
  cesta: { uid: 'api::cesta.cesta', label: 'cesta' },
  plano: { uid: 'api::plano.plano', label: 'plano' },
};
const cents = (value) => Math.round(Number(value) * 100);
const integerId = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const relationId = (value) => integerId(value?.id ?? value);

const validateItem = async (item, lojaId, strapi) => {
  const tipo = String(item.tipo ?? item.type ?? '');
  const meta = TYPES[tipo];
  if (!meta) throw ERROR('Tipo de item inválido.');
  const id = integerId(item.id);
  const quantidade = Number(item.quantidade ?? item.quantity);
  if (!id || !Number.isSafeInteger(quantidade) || quantidade < 1) throw ERROR('Item ou quantidade inválida.');
  const entity = await strapi.entityService.findOne(meta.uid, id, { populate: ['loja', 'lojas'] });
  if (!entity || entity.publishedAt === null) throw ERROR('Item indisponível.', 404);
  const lojaIds = [relationId(entity.loja), ...(Array.isArray(entity.lojas) ? entity.lojas.map(relationId) : [])].filter(Boolean);
  if (!lojaIds.includes(lojaId)) throw ERROR('Item não pertence à loja selecionada.', 403);
  if (entity.quantidade != null && Number(entity.quantidade) < quantidade) throw ERROR('Estoque insuficiente.');
  const valor = Number(entity.valor);
  if (!Number.isFinite(valor) || valor <= 0 || !Number.isSafeInteger(cents(valor))) throw ERROR('Preço indisponível.');
  const valorCentavos = cents(valor);
  return {
    id, tipo, nome: String(entity.nome || entity.descricao || meta.label), quantidade,
    valor_unitario: valorCentavos / 100, valor_total: (valorCentavos * quantidade) / 100,
  };
};

const normalizeAndValidate = async (data, strapi) => {
  const lojaId = integerId(data.loja ?? data.storeId);
  if (!lojaId) throw ERROR('Loja obrigatória.');
  const loja = await strapi.entityService.findOne('api::loja.loja', lojaId);
  if (!loja || loja.publishedAt === null) throw ERROR('Loja não encontrada.', 404);
  const input = data.itens;
  if (!Array.isArray(input) || !input.length) throw ERROR('O pedido precisa possuir pelo menos um item.');
  if (input.length > 100) throw ERROR('Quantidade de itens excedida.');
  const uniques = new Set();
  const itens = [];
  for (const item of input) {
    const chave = `${item?.tipo ?? item?.type}:${item?.id}`;
    if (uniques.has(chave)) throw ERROR('Item repetido no pedido.');
    uniques.add(chave);
    itens.push(await validateItem(item || {}, lojaId, strapi));
  }
  const totalCentavos = itens.reduce((acc, item) => acc + cents(item.valor_total), 0);
  if (!Number.isSafeInteger(totalCentavos) || totalCentavos <= 0) throw ERROR('Valor total inválido.');
  const tipoEntrega = data.tipo_entrega || 'Receber';
  if (!['Receber', 'Buscar'].includes(tipoEntrega)) throw ERROR('Tipo de entrega inválido.');
  return { lojaId, loja, itens, valorTotal: totalCentavos / 100, tipoEntrega };
};

module.exports = ({ strapi }) => ({
  async createPedido(data = {}, user) {
    const { lojaId, loja, itens, valorTotal, tipoEntrega } = await normalizeAndValidate(data, strapi);
    // Falha antes de criar o pedido quando a loja não possui dados Pix.
    pagamentoService._test.pixConfig(loja);
    // Identidade e preço são calculados no servidor; a cobrança é vinculada ao pedido persistido.
    const pedido = await strapi.entityService.create('api::pedido.pedido', {
      data: {
        codigo: `PED-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        status: 'AGUARDANDO_PAGAMENTO',
        tipo_entrega: tipoEntrega, valor_total: valorTotal, itens,
        cliente: user.id, loja: lojaId,
        endereco_entrega: relationId(user.endereco) || undefined,
        historico_status: [{ status: 'AGUARDANDO_PAGAMENTO', data: new Date().toISOString(), observacao: 'Pedido criado pelo cliente' }],
      },
    });
    try {
      await pagamentoService({ strapi }).createForPedido(pedido, loja, user.id);
    } catch (originalError) {
      // Não deixar pedido confirmado sem cobrança quando a emissão falhar.
      try {
        await strapi.entityService.delete('api::pedido.pedido', pedido.id);
      } catch (rollbackError) {
        strapi.log?.error?.('HU05: falha ao reverter pedido sem cobrança', rollbackError);
        throw ERROR('Falha ao emitir cobrança e ao reverter o pedido. Entre em contato com o suporte.', 500);
      }
      throw originalError;
    }
    return pedido;
  },
  async findMine(userId) {
    const rows = await strapi.entityService.findMany('api::pedido.pedido', {
      filters: { cliente: { id: userId } },
      populate: ['cliente', 'loja'],
      sort: { createdAt: 'desc' },
      limit: 100,
    });
    // Nunca confiar em filtros do cliente nem devolver objetos completos
    // de usuário, loja, endereço ou metadados internos.
    return (Array.isArray(rows) ? rows : [])
      .filter(row => relationId(row.cliente) === Number(userId))
      .map(row => ({
        id: row.id,
        codigo: row.codigo,
        status: row.status,
        tipo_entrega: row.tipo_entrega,
        valor_total: row.valor_total,
        createdAt: row.createdAt,
        loja: row.loja ? { id: relationId(row.loja), nome: String(row.loja.nome || '') } : null,
        itens: (Array.isArray(row.itens) ? row.itens : []).map(item => ({
          id: item.id, tipo: item.tipo, nome: item.nome,
          quantidade: item.quantidade, valor_unitario: item.valor_unitario,
          valor_total: item.valor_total,
        })),
      }));
  },
});
module.exports._test = { validateItem, normalizeAndValidate };
