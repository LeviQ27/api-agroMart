'use strict';

/**
 * HU02: consulta somente-leitura aos registros legados de pedidos e pagamentos.
 * Nunca utiliza identificadores de loja fornecidos pelo cliente como autorização.
 */
const UID = 'api::extrato.extrato';

const getId = (relation) => {
  const raw = relation && typeof relation === 'object' ? (relation.id ?? relation.data?.id) : relation;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
};

const toPublicRecord = (extrato) => ({
  id: extrato.id,
  loja_id: getId(extrato.loja),
  cliente_id: getId(extrato.user),
  tipo_de_entrega: extrato.tipo_de_entrega,
  entregue: Boolean(extrato.entregue),
  pagamento_realizado: Boolean(extrato.pagamento_realizado),
  itens: (Array.isArray(extrato.itens) ? extrato.itens : []).map((item) => ({
    id: item.id,
    quantidade: item.quantidade,
    valor: item.valor,
  })),
});

const failure = (status, message) => Object.assign(new Error(message), { status });

module.exports = ({ strapi }) => ({
  async authenticatedFarmer(ctx) {
    const authorization = String(ctx.request?.header?.authorization || '');
    const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);
    if (!match) throw failure(401, 'Autenticação obrigatória.');

    let payload;
    try {
      payload = await strapi.plugin('users-permissions').service('jwt').verify(match[1]);
    } catch (_) {
      throw failure(401, 'Sessão inválida ou expirada.');
    }
    const userId = getId(payload?.id);
    if (!userId) throw failure(401, 'Sessão inválida ou expirada.');

    const user = await strapi.entityService.findOne('plugin::users-permissions.user', userId, {
      populate: ['loja', 'role'],
    });
    if (!user || user.blocked) throw failure(401, 'Usuário não autenticado ou bloqueado.');

    // No esquema original, o vínculo user.loja identifica a loja atribuída ao agricultor.
    const lojaId = getId(user.loja);
    if (!lojaId) throw failure(403, 'O usuário não possui uma loja vinculada.');
    const role = String(user.role?.name || user.role?.type || '').toLowerCase();
    if (role.includes('authenticated') || role.includes('cliente') || role.includes('consumer')) {
      throw failure(403, 'A consulta é restrita ao agricultor responsável pela loja.');
    }
    return { userId, lojaId };
  },

  async listForFarmer(lojaId) {
    const rows = await strapi.entityService.findMany(UID, {
      filters: { loja: { id: lojaId } },
      populate: ['loja', 'user', 'itens'],
      sort: { createdAt: 'desc' },
      limit: 100,
    });
    // Defesa adicional caso uma implementação de consulta ignore ou altere o filtro.
    return rows.filter((row) => getId(row.loja) === lojaId).map(toPublicRecord);
  },

  async oneForFarmer(lojaId, id) {
    const extratoId = getId(id);
    if (!extratoId) throw failure(400, 'Identificador de registro inválido.');
    const row = await strapi.entityService.findOne(UID, extratoId, {
      populate: ['loja', 'user', 'itens'],
    });
    if (!row || getId(row.loja) !== lojaId) throw failure(404, 'Registro não encontrado.');
    return toPublicRecord(row);
  },
});

module.exports.getId = getId;
module.exports.toPublicRecord = toPublicRecord;
