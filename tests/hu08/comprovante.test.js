'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { enviarComprovante, validateFile, MAX_BYTES } = require('../../src/api/pagamento/services/comprovante');
const routes = require('../../src/api/pagamento/routes/pagamento').routes;

const mk = async (contents = Buffer.from('%PDF-1.7\nhello'), opts = {}) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'agro-hu08-'));
  const filepath = path.join(tmp, 'tempfile');
  await fs.writeFile(filepath, contents);
  const file = { filepath, originalFilename: opts.name || 'nota.pdf', mimetype: opts.mime || 'application/pdf' };
  return { tmp, file, storageDir: path.join(tmp, 'private') };
};
const st = ({ owner = 5, status = 'PENDENTE', failUpdate = false, missing = false } = {}) => {
  const row = missing ? null : { id: 12, consumidor: { id: owner }, status, comprovante_chave: null };
  const changes = [];
  const strapi = { entityService: {
    findOne: async () => row,
    update: async (_type, id, { data }) => { changes.push(data); if (failUpdate) throw Error('db error'); return { ...row, ...data }; },
  } };
  return { strapi, changes };
};
const run = async (ctx, params = {}) => enviarComprovante(ctx.strapi, params.userId ?? 5, params.id ?? 12, { comprovante: ctx.file }, {storageDir:ctx.storageDir});

test('rota POST do comprovante está registrada', () => assert.ok(routes.some(r => r.method === 'POST' && r.path === '/pagamentos/:id/comprovante')));
test('salva comprovante privado e só depois altera status', async () => {
  const ctx = { ...await mk(), ...st() }; const data = await run(ctx);
  assert.equal(data.status, 'COMPROVANTE_ENVIADO');
  assert.equal(ctx.changes.length, 1);
  assert.equal(ctx.changes[0].comprovante_nome, 'nota.pdf');
  const files = await fs.readdir(ctx.storageDir);
  assert.equal(files.length, 1);
  assert.match(files[0], /^[a-f0-9-]{36}\.pdf$/);
  assert.equal(await fs.readFile(path.join(ctx.storageDir, files[0]), 'utf8'), '%PDF-1.7\nhello');
  assert.equal('comprovante_chave' in data, false);
  await fs.rm(ctx.tmp, {recursive:true,force:true});
});
test('cliente sem autenticação não pode enviar', async () => {
  const ctx={...await mk(), ...st()};
  await assert.rejects(() => run(ctx,{userId:0}),{status:401});
  await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('não informa existência de comprovante de cliente diferente', async () => {
  const ctx={...await mk(), ...st({owner:6})};
  await assert.rejects(()=>run(ctx),{status:404});
  assert.equal(ctx.changes.length,0); await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('não permite reenvio em cobrança finalizada', async () => {
  const ctx={...await mk(), ...st({status:'APROVADO'})};
  await assert.rejects(()=>run(ctx),{status:409});
  await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('rejeita extensão proibida antes de alterar registro', async () => {
  const ctx={...await mk(undefined,{name:'arquivo.exe'}),...st()};
  await assert.rejects(()=>run(ctx),{status:400});
  assert.equal(ctx.changes.length,0);await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('rejeita conteúdo que não corresponde ao tipo declarado', async () => {
  const ctx={...await mk(Buffer.from('not a real pdf')),...st()};
  await assert.rejects(()=>run(ctx),{status:400});
  await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('rejeita arquivo acima do limite', async () => {
  const ctx={...await mk(Buffer.alloc(MAX_BYTES+1)),...st()};
  await assert.rejects(()=>run(ctx),{status:400});
  await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('limpa arquivo privado quando banco falha e não confirma envio', async () => {
  const ctx={...await mk(),...st({failUpdate:true})};
  await assert.rejects(()=>run(ctx),{status:500});
  assert.deepEqual(await fs.readdir(ctx.storageDir),[]);
  await fs.rm(ctx.tmp,{recursive:true,force:true});
});
test('metadados de PDF, PNG e JPEG têm formatos permitidos', async () => {
  const cases=[['a.pdf','application/pdf',Buffer.from('%PDF-1.5')],['a.png','image/png',Buffer.from([137,80,78,71,13,10,26,10,0])],['a.jpeg','image/jpeg',Buffer.from([255,216,255,224,0])]];
  for(const [name,mime,bytes] of cases){const ctx=await mk(bytes,{name,mime});const value=await validateFile(ctx.file);assert.equal(value.mime,mime);await fs.rm(ctx.tmp,{recursive:true,force:true});}
});
