'use strict';
const { parseReceipt, compareReceipt } = require('../../src/api/pagamento/services/ocr-comprovante');

describe('OCR Pix - extração e comparação assistida', () => {
  test('extrai valor de comprovante em português', () => {
    const data = parseReceipt('Comprovante Pix\nValor transferido\nR$ 21,99\nData 27/10/2026');
    expect(data.valor_identificado).toBe(21.99);
    expect(data.datas_encontradas).toContain('27/10/2026');
  });
  test('identifica divergência sem aprovar pagamento', () => {
    const data = parseReceipt('Valor transferido: R$ 19,00');
    const result = compareReceipt(data, { valor: '21.99' }, 88);
    expect(result.situacao).toBe('DIVERGENCIA_VALOR');
    expect(result.valor_confere).toBe(false);
  });
  test('valor igual ainda requer conferência', () => {
    const data = parseReceipt('Valor pago R$ 21,99');
    const result = compareReceipt(data, { valor: 21.99 }, 90);
    expect(result.situacao).toBe('CONFERENCIA_MANUAL_RECOMENDADA');
  });
});

describe('Verificações documentais detalhadas', () => {
  test('confere valor e recebedor presentes no texto', () => {
    const parsed = parseReceipt('Valor pago R$ 21,99\nRecebedor Fazenda Verde');
    const result = compareReceipt(parsed, { valor: 21.99, nome_recebedor: 'FAZENDA VERDE' }, 94);
    expect(result.verificacoes.find(c => c.campo === 'Valor').resultado).toBe('COMPATIVEL');
    expect(result.verificacoes.find(c => c.campo === 'Recebedor').resultado).toBe('COMPATIVEL');
  });
  test('não acusa divergência quando chave Pix ou TxID não constam no comprovante', () => {
    const result = compareReceipt(parseReceipt('Valor R$ 21,99'), { valor: 21.99, chave_pix: 'teste@pix.com', txid: 'ABC12345' }, 85);
    expect(result.verificacoes.find(c => c.campo === 'Chave Pix').resultado).toBe('NAO_IDENTIFICADO');
    expect(result.verificacoes.find(c => c.campo === 'TxID').resultado).toBe('NAO_IDENTIFICADO');
  });
});
