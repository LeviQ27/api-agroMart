"use strict";

const crypto = require('node:crypto');
const UID = 'api::pagamento.pagamento';
const error = (message, status = 400) => Object.assign(new Error(message), { status });
const relationId = value => Number(value?.id ?? value);
const ascii = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '');
const merchantText = (value, max) => ascii(value).toUpperCase().replace(/[^A-Z0-9 .\-]/g, '').trim().slice(0, max);
const tlv = (tag, value) => {
  const text = String(value);
  const size = Buffer.byteLength(text, 'utf8');
  if (size > 99) throw error('Campo Pix excede o limite do BR Code.');
  return `${tag}${String(size).padStart(2, '0')}${text}`;
};
const crc16 = input => {
  let crc = 0xffff;
  for (const b of Buffer.from(input, 'utf8')) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i += 1) crc = ((crc & 0x8000) ? ((crc << 1) ^ 0x1021) : (crc << 1)) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
};
const pixConfig = loja => {
  const chave = String(loja?.chave_pix || '').trim();
  const nome = merchantText(loja?.nome_recebedor_pix, 25);
  const cidade = merchantText(loja?.cidade_recebedor_pix || 'BRASILIA', 15);
  if (!chave || !nome || !cidade || !/^[\x21-\x7E]{1,77}$/.test(chave))
    throw error('Configure uma chave Pix válida e o nome do recebedor na loja antes de confirmar o pedido.', 422);
  return { chave, nome, cidade };
};
const makePix = (config, valor, txid) => {
  const cents = Math.round(Number(valor) * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw error('Valor da cobrança inválido.', 422);
  if (!/^[A-Z0-9]{1,25}$/.test(txid)) throw error('Identificador Pix inválido.');
  const base = [
    tlv('00', '01'),
    tlv('26', tlv('00', 'br.gov.bcb.pix') + tlv('01', config.chave)),
    tlv('52', '0000'), tlv('53', '986'),
    tlv('54', (cents / 100).toFixed(2)),
    tlv('58', 'BR'), tlv('59', config.nome), tlv('60', config.cidade),
    tlv('62', tlv('05', txid)),
  ].join('');
  const withTag = `${base}6304`;
  return withTag + crc16(withTag);
};

module.exports = ({ strapi }) => ({
  // Somente o backend emite a cobrança: nenhum valor/chave/cliente enviado pelo app é aceito.
  async createForPedido(pedido, loja, clienteId) {
    const pedidoId = relationId(pedido);
    const lojaId = relationId(loja);
    if (!Number.isSafeInteger(pedidoId) || pedidoId <= 0 || !Number.isSafeInteger(lojaId) || lojaId <= 0)
      throw error('Pedido ou loja inválidos.');
    const existing = await strapi.entityService.findMany(UID, { filters: { pedido: { id: pedidoId } }, limit: 1 });
    if (existing.length) return existing[0];
    const config = pixConfig(loja);
    const txid = `AGRO${crypto.randomBytes(10).toString('hex').toUpperCase()}`.slice(0, 25);
    const payload = makePix(config, pedido.valor_total, txid);
    return strapi.entityService.create(UID, { data: {
      referencia_pedido: String(pedido.codigo || `PED-${pedidoId}`),
      valor: pedido.valor_total, status: 'PENDENTE', tipo: 'PIX',
      chave_pix: config.chave, nome_recebedor: config.nome, cidade_recebedor: config.cidade,
      txid, pix_copia_cola: payload, pedido: pedidoId, loja: lojaId,
      consumidor: Number(clienteId),
      historico_status: [{ status: 'PENDENTE', observacao: 'Cobrança criada para o pedido', data: new Date().toISOString() }],
    } });
  },
});
module.exports._test = { pixConfig, makePix, crc16, tlv };
