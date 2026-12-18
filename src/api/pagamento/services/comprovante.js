"use strict";

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const PAGAMENTO = 'api::pagamento.pagamento';
const MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_DIR = path.resolve(process.cwd(), 'private', 'comprovantes');
const fail = (message, status) => Object.assign(new Error(message), { status });
const idOf = value => Number(value?.id ?? value?.data?.id ?? value?.data?.attributes?.id ?? value);
const validId = value => /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
const ALLOWED = Object.freeze({
  pdf: { mime: 'application/pdf', ext: '.pdf' },
  png: { mime: 'image/png', ext: '.png' },
  jpg: { mime: 'image/jpeg', ext: '.jpg' },
});

const signature = bytes => {
  if (bytes.length >= 5 && bytes.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
};

const normalizeFile = files => {
  const file = files?.comprovante;
  if (!file || Array.isArray(file)) throw fail('Selecione um único comprovante PDF, PNG ou JPEG.', 400);
  return file;
};

const validateFile = async file => {
  const source = file.filepath || file.path;
  if (typeof source !== 'string' || !source) throw fail('Arquivo não recebido. Tente novamente.', 400);
  const name = path.basename(String(file.originalFilename || file.name || 'comprovante')).slice(0, 150);
  const ext = path.extname(name).toLowerCase();
  const expected = ext === '.jpeg' ? 'jpg' : ext.slice(1);
  if (!ALLOWED[expected]) throw fail('Formato não permitido. Envie PDF, PNG ou JPG/JPEG.', 400);
  const mime = String(file.mimetype || file.type || '').toLowerCase();
  if (mime !== ALLOWED[expected].mime) throw fail('Tipo de arquivo incompatível. Envie PDF, PNG ou JPG/JPEG.', 400);
  let handle;
  try {
    handle = await fs.open(source, 'r');
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_BYTES) throw fail('Comprovante vazio ou maior que 5 MB.', 400);
    const bytes = Buffer.alloc(8);
    await handle.read(bytes, 0, bytes.length, 0);
    if (signature(bytes) !== expected) throw fail('O conteúdo do arquivo não corresponde ao formato informado.', 400);
    return { source, name, mime, size: stat.size, ext: ALLOWED[expected].ext };
  } catch (error) {
    if (error.status) throw error;
    throw fail('Não foi possível ler o arquivo enviado.', 400);
  } finally { await handle?.close(); }
};

const responseDTO = row => ({
  id: Number(row.id),
  status: String(row.status),
  comprovante: {
    nome: String(row.comprovante_nome || ''),
    tamanho: Number(row.comprovante_tamanho || 0),
    formato: String(row.comprovante_mime || ''),
    enviado_em: row.comprovante_enviado_em || null,
  },
});

const enviarComprovante = async (strapi, clienteId, pagamentoId, files, options = {}) => {
  if (!validId(clienteId)) throw fail('Autenticação obrigatória.', 401);
  if (!validId(pagamentoId)) throw fail('Identificador de cobrança inválido.', 400);
  const file = await validateFile(normalizeFile(files));
  const row = await strapi.entityService.findOne(PAGAMENTO, Number(pagamentoId), { populate: ['consumidor', 'pedido'] });
  // Disfarçar existência de cobranças de terceiros.
  if (!row || idOf(row.consumidor) !== Number(clienteId)) throw fail('Cobrança não encontrada.', 404);
  if (row.status !== 'PENDENTE' || row.comprovante_chave)
    throw fail('Esta cobrança não aceita novo comprovante.', 409);
  const folder = path.resolve(options.storageDir || process.env.AGROMART_COMPROVANTES_DIR || DEFAULT_DIR);
  const key = crypto.randomUUID() + file.ext;
  const destination = path.join(folder, key);
  let written = false;
  try {
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    // O arquivo fica fora de public/uploads, com nome aleatório e não exposto por URL.
    await fs.copyFile(file.source, destination, require('node:fs').constants.COPYFILE_EXCL);
    written = true;
    await fs.chmod(destination, 0o600);
    const updated = await strapi.entityService.update(PAGAMENTO, Number(pagamentoId), {
      data: {
        comprovante_chave: key,
        comprovante_nome: file.name,
        comprovante_mime: file.mime,
        comprovante_tamanho: file.size,
        comprovante_enviado_em: new Date().toISOString(),
        status: 'COMPROVANTE_ENVIADO',
      },
    });
    return responseDTO(updated);
  } catch (error) {
    if (written) await fs.unlink(destination).catch(() => {});
    if (error.status) throw error;
    throw fail('Não foi possível salvar o comprovante. Nenhum envio foi confirmado.', 500);
  }
};

module.exports = { enviarComprovante, validateFile, normalizeFile, MAX_BYTES };
