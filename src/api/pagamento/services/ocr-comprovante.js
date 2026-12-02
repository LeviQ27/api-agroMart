'use strict';

// OCR assistido: nunca confirma automaticamente uma transferência Pix.
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/tiff', 'image/bmp']);
const MAX_BYTES = 10 * 1024 * 1024;

function moneyCandidates(text) {
  const out = [];
  // Exige centavos para reduzir confusão com datas, contas e identificadores.
  const re = /(?:R\$\s*)?(\d{1,3}(?:[.\s]\d{3})*|\d{1,7})\s*[,\.]\s*(\d{2})(?!\d)/g;
  for (const match of text.matchAll(re)) {
    const integral = match[1].replace(/[^\d]/g, '');
    const value = Number(`${integral}.${match[2]}`);
    if (Number.isFinite(value) && value > 0 && value <= 1000000) out.push({ valor: value, trecho: match[0] });
  }
  return out;
}

function findLabeledValue(lines, pattern, maxLookahead = 2) {
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(pattern);
    if (!match) continue;
    const inline = line.slice((match.index || 0) + match[0].length).replace(/^\s*[:\-]\s*/, '').trim();
    if (inline.length >= 3 && !/^[:\-]*$/.test(inline)) return inline;
    for (let j = i + 1; j <= Math.min(i + maxLookahead, lines.length - 1); j += 1) {
      if (lines[j].length >= 3 && !/^(?:cpf|cnpj|banco|ag[eê]ncia|institui[cç][aã]o|chave|valor|data|pix|conta|recebedor|destinat[aá]rio|pagador)\s*:?$/i.test(lines[j])) return lines[j];
    }
  }
  return null;
}

function parseReceipt(text) {
  const clean = String(text || '').replace(/\r/g, '');
  const lines = clean.split('\n').map(line => line.trim()).filter(Boolean);
  const values = moneyCandidates(clean);
  let primary = null;
  for (let i = 0; i < lines.length; i += 1) {
    if (/\b(?:valor\s*(?:pago|transferido|da\s+transfer[eê]ncia|do\s+pix)?|total\s*(?:pago|transferido)|quantia)\b/i.test(lines[i])) {
      const m = moneyCandidates(lines[i]);
      const next = lines[i + 1] ? moneyCandidates(lines[i + 1]) : [];
      if (m.length || next.length) { primary = (m[0] || next[0]).valor; break; }
    }
  }
  const dates = [...clean.matchAll(/\b([0-3]?\d[\/\.-][01]?\d[\/\.-](?:20)?\d{2,4})\b/g)].map(m => m[1]);
  const receiptRecipient = findLabeledValue(lines, /^(?:nome\s*(?:do|da)\s*)?(?:recebedor|destinat[aá]rio|favorecido|benefici[aá]rio)\b(?:\s*(?:do|da)\s*pix)?/i);
  const receiptPayer = findLabeledValue(lines, /^(?:nome\s*(?:do|da)\s*)?(?:pagador|remetente|debitado\s+de|origem)\b/i);
  const transactionId = findLabeledValue(lines, /^(?:txid|id\s*(?:da|de)\s*(?:transa[cç][aã]o|opera[cç][aã]o)|identificador(?:\s*(?:da|de)\s*(?:transa[cç][aã]o|opera[cç][aã]o))?|c[oó]digo\s*(?:da|de)\s*(?:autentica[cç][aã]o|transa[cç][aã]o)|autentica[cç][aã]o)\b/i);
  const key = findLabeledValue(lines, /^(?:chave\s*(?:pix|do\s+pix)|pix\s*key)\b/i);
  const bank = findLabeledValue(lines, /^(?:institui[cç][aã]o(?:\s+financeira)?|banco(?:\s+do\s+(?:recebedor|destinat[aá]rio))?)\b/i);
  const status = findLabeledValue(lines, /^(?:situa[cç][aã]o|status)\b/i);
  return {
    valor_identificado: primary ?? (values.length === 1 ? values[0].valor : null),
    valores_encontrados: [...new Set(values.map(v => v.valor))].slice(0, 15),
    datas_encontradas: [...new Set(dates)].slice(0, 8),
    recebedor_identificado: receiptRecipient,
    pagador_identificado: receiptPayer,
    chave_pix_identificada: key,
    identificador_texto: transactionId,
    instituicao_identificada: bank,
    status_identificado: status,
    texto_extraido: clean.slice(0, 16000),
  };
}

function normalizeName(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function similarName(found, expected) {
  const a = normalizeName(found);
  const b = normalizeName(expected);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const tokens = b.split(' ').filter(t => t.length >= 3);
  return tokens.length >= 2 && tokens.every(t => a.split(' ').includes(t));
}

function compareReceipt(extracted, payment, confidence) {
  const amount = Number(payment.valor);
  const expected = Math.round(amount * 100);
  const values = (extracted.valores_encontrados || []).map(v => Math.round(Number(v) * 100));
  const explicit = extracted.valor_identificado == null ? null : Math.round(Number(extracted.valor_identificado) * 100);
  // O valor em outra parte do comprovante não é prova de que seja o valor da transferência.
  const valueKnown = explicit !== null || values.length === 1;
  const knownAmount = explicit !== null ? explicit : (values.length === 1 ? values[0] : null);
  const valueMatch = valueKnown && knownAmount === expected;
  const recipient = payment.nome_recebedor || payment.loja?.nome_recebedor_pix || '';
  const text = normalizeName(extracted.texto_extraido);
  const extractedRecipient = extracted.recebedor_identificado;
  const receiverFound = Boolean(extractedRecipient || (recipient && text.includes(normalizeName(recipient))));
  const receiverMatch = receiverFound && (extractedRecipient ? similarName(extractedRecipient, recipient) : true);
  const key = String(payment.chave_pix || '').trim();
  const compact = value => String(value || '').toLowerCase().replace(/[\s.()\-]/g, '');
  const fullText = compact(extracted.texto_extraido);
  const extractedKey = extracted.chave_pix_identificada;
  const keyFound = Boolean(key && (extractedKey || fullText.includes(compact(key))));
  const keyMatch = Boolean(keyFound && (extractedKey ? compact(extractedKey).includes(compact(key)) : true));
  const txid = String(payment.txid || '').trim();
  const transaction = extracted.identificador_texto;
  // O ID bancário de autenticação NÃO equivale necessariamente ao TxID BR Code.
  const txidMatch = txid.length >= 4 && fullText.includes(compact(txid));
  const checks = [
    { campo: 'Valor', esperado: Number.isFinite(amount) ? amount : null, encontrado: valueKnown ? knownAmount / 100 : null, resultado: !valueKnown ? 'NAO_IDENTIFICADO' : valueMatch ? 'COMPATIVEL' : 'DIVERGENTE' },
    { campo: 'Recebedor', esperado: recipient || null, encontrado: extractedRecipient || (receiverFound ? recipient : null), resultado: !receiverFound ? 'NAO_IDENTIFICADO' : receiverMatch ? 'COMPATIVEL' : 'DIVERGENTE' },
    { campo: 'Chave Pix', esperado: key || null, encontrado: extractedKey || (keyMatch ? key : null), resultado: !keyFound ? 'NAO_IDENTIFICADO' : keyMatch ? 'COMPATIVEL' : 'DIVERGENTE' },
    { campo: 'TxID', esperado: txid || null, encontrado: txidMatch ? txid : null, resultado: txidMatch ? 'COMPATIVEL' : 'NAO_IDENTIFICADO' },
    { campo: 'Data do comprovante', esperado: null, encontrado: extracted.datas_encontradas?.[0] || null, resultado: extracted.datas_encontradas?.length ? 'INFORMATIVO' : 'NAO_IDENTIFICADO' },
    { campo: 'Pagador', esperado: null, encontrado: extracted.pagador_identificado || null, resultado: extracted.pagador_identificado ? 'INFORMATIVO' : 'NAO_IDENTIFICADO' },
    { campo: 'Instituição', esperado: null, encontrado: extracted.instituicao_identificada || null, resultado: extracted.instituicao_identificada ? 'INFORMATIVO' : 'NAO_IDENTIFICADO' },
    { campo: 'Identificador bancário', esperado: null, encontrado: transaction || null, resultado: transaction ? 'INFORMATIVO' : 'NAO_IDENTIFICADO' },
    { campo: 'Situação declarada', esperado: null, encontrado: extracted.status_identificado || null, resultado: extracted.status_identificado ? 'INFORMATIVO' : 'NAO_IDENTIFICADO' },
  ];
  const comparable = checks.filter(c => c.esperado !== null);
  const compatible = comparable.filter(c => c.resultado === 'COMPATIVEL').length;
  const divergent = comparable.filter(c => c.resultado === 'DIVERGENTE').length;
  const identified = compatible + divergent;
  const coverage = comparable.length ? Math.round(100 * identified / comparable.length) : 0;
  const consistency = identified ? Math.round(100 * compatible / identified) : 0;
  const status = divergent ? 'DIVERGENCIA_DOCUMENTAL' : valueMatch ? 'CONFERENCIA_MANUAL_RECOMENDADA' : 'DADOS_INSUFICIENTES';
  return {
    situacao: status,
    validacao_documental: divergent ? 'DIVERGENCIA' : valueMatch ? 'VALOR_COMPATIVEL' : 'INCONCLUSIVA',
    valor_cobranca: amount,
    valor_confere: Boolean(valueMatch),
    verificacoes: checks,
    cobertura_verificacao: coverage,
    compatibilidade_identificados: consistency,
    campos_esperados: comparable.length, campos_identificados: identified, campos_divergentes: divergent,
    confianca_ocr: Number.isFinite(confidence) ? Number(confidence.toFixed(2)) : null,
    avisos: [
      ...(!valueKnown ? ['Não foi possível identificar um valor de transferência inequívoco.'] : []),
      ...(values.length > 1 ? ['O documento contém múltiplos valores, confira o valor efetivamente transferido.'] : []),
      ...(transaction && !txidMatch ? ['Um identificador de autenticação bancária não deve ser confundido com o TxID da cobrança.'] : []),
      'Formatos de comprovante variam entre bancos: campos ausentes são marcados como não identificados.',
      'OCR verifica coerência documental, mas não comprova autenticidade nem liquidação bancária. Aprovação permanece manual.',
    ],
  };
}

async function readPdfPages(pdfFilename) {
  const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');
  const { createCanvas } = require('@napi-rs/canvas');
  const pdfBytes = new Uint8Array(await fs.readFile(pdfFilename));
  const task = pdfjs.getDocument({ data: pdfBytes, useSystemFonts: true, disableFontFace: true });
  const document = await task.promise;
  try {
    const results = [];
    for (let n = 1; n <= Math.min(document.numPages, 3); n += 1) {
      const page = await document.getPage(n);
      const content = await page.getTextContent();
      const extractedText = (content.items || []).map(i => `${i.str || ''}${i.hasEOL ? '\n' : ' '}`).join('');
      if (extractedText.replace(/\s/g, '').length >= 80) {
        results.push({ text: extractedText, confidence: null, method: 'PDF com camada de texto' });
        continue;
      }
      const original = page.getViewport({ scale: 1 });
      const scale = Math.min(2.4, 2400 / Math.max(original.width, original.height));
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'agromart-ocr-'));
      const filename = path.join(dir, 'pagina.png');
      try {
        await fs.writeFile(filename, canvas.toBuffer('image/png'));
        const recognized = await recognizeImage(filename);
        results.push({ ...recognized, method: 'Tesseract.js em PDF renderizado' });
      } finally { await fs.rm(dir, { recursive: true, force: true }); }
    }
    return results;
  } finally { await document.destroy(); }
}

async function recognizeImage(filename) {
  const { createWorker } = require('tesseract.js');
  const worker = await createWorker('por');
  try {
    const result = await worker.recognize(filename);
    return { text: result.data?.text || '', confidence: Number(result.data?.confidence) };
  } finally {
    await worker.terminate();
  }
}

async function analyzeReceipt(file, payment) {
  const type = String(file?.mimetype || file?.type || '').toLowerCase();
  const filepath = file?.filepath || file?.path;
  if (!filepath) throw new Error('Arquivo temporário do comprovante não disponível para OCR.');
  const stats = await fs.stat(filepath);
  if (stats.size > MAX_BYTES) throw new Error('O comprovante excede o limite de 10 MB.');
  if (!IMAGE_MIMES.has(type) && type !== 'application/pdf') throw new Error('Envie uma imagem PNG, JPG, WEBP, TIFF, BMP ou PDF.');

  try {
    let recognized;
    if (type === 'application/pdf') {
      const pages = await readPdfPages(filepath);
      recognized = {
        text: pages.map(p => p.text).join('\n'),
        confidence: pages.some(p => p.confidence != null) ? pages.filter(p => p.confidence != null).reduce((sum, p) => sum + p.confidence, 0) / pages.filter(p => p.confidence != null).length : null,
        method: pages.map(p => p.method).filter((v, i, a) => a.indexOf(v) === i).join(' / '),
      };
    } else recognized = { ...await recognizeImage(filepath), method: 'Tesseract.js' };
    const extracted = parseReceipt(recognized.text);
    return {
      mecanismo: `${recognized.method} (português)`,
      analisado_em: new Date().toISOString(),
      ...extracted,
      ...compareReceipt(extracted, payment, recognized.confidence),
    };
  } catch (error) {
    return { situacao: 'OCR_INDISPONIVEL', mensagem: `Análise OCR não concluída: ${error.message}`, analisado_em: new Date().toISOString() };
  }
}

module.exports = { analyzeReceipt, parseReceipt, compareReceipt };
