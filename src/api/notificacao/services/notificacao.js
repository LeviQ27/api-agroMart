'use strict';
const UID = 'api::notificacao.notificacao';
const money = value => Number(value).toLocaleString('pt-BR', {style:'currency',currency:'BRL'});
const getId = value => Number(value?.id || value?.data?.id || value || 0);

module.exports = ({ strapi }) => ({
  async criarCobrancaAssinatura({ clienteId, assinaturaId, pagamentoId, valor, lojaNome, primeiraCobranca = false }) {
    const cliente = getId(clienteId);
    const pagamento = getId(pagamentoId);
    if (!cliente || !pagamento) {
      throw new Error(`Notificação de assinatura sem cliente ou pagamento: cliente=${cliente}, pagamento=${pagamento}`);
    }
    const existentes = await strapi.entityService.findMany(UID, {
      filters: { pagamento_id: pagamento, tipo: 'COBRANCA_ASSINATURA' }, limit: 1,
    });
    if (existentes.length) return existentes[0];

    const amount = Number(valor);
    if (!Number.isFinite(amount) || amount < 0) throw new Error('Valor inválido para a notificação de cobrança.');
    const textoLoja = lojaNome ? ` da loja ${lojaNome}` : '';
    const titulo = primeiraCobranca ? 'Assinatura realizada com sucesso' : 'Nova cobrança da assinatura';
    const mensagem = primeiraCobranca
      ? `Sua assinatura${textoLoja} foi realizada! O valor de ${money(amount)} está disponível para pagamento via Pix em Meus Pagamentos.`
      : `Uma nova cobrança de ${money(amount)} da sua assinatura${textoLoja} está disponível para pagamento via Pix em Meus Pagamentos.`;
    return strapi.entityService.create(UID, { data: {
      cliente, assinatura_id: getId(assinaturaId) || null, pagamento_id: pagamento,
      titulo, mensagem, tipo: 'COBRANCA_ASSINATURA', lida: false,
    }});
  },
});
