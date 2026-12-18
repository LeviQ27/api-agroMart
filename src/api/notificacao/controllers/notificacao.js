
'use strict';
const UID='api::notificacao.notificacao';
const getUser=async ctx=>{
 const header=ctx.request.header.authorization || '';
 if(!header.startsWith('Bearer ')) return null;
 try {
  const token=await strapi.plugin('users-permissions').service('jwt').verify(header.slice(7));
  if(!token?.id) return null;
  return await strapi.entityService.findOne('plugin::users-permissions.user',token.id);
 } catch (_) { return null; }
};
// Recupera avisos de cobranças emitidas antes da correção ou quando a
// criação da notificação falhou. Sempre limita a busca ao cliente autenticado.
const reconciliarCobrancas = async user => {
 const payments = await strapi.entityService.findMany('api::pagamento.pagamento', {
  filters: { consumidor: { id: user.id } },
  populate: ['assinatura', 'loja'], sort: { createdAt: 'desc' }, limit: 200,
 });
 const subscriptionPayments = payments.filter(p => p.assinatura && p.assinatura.id);
 const existing = await strapi.entityService.findMany(UID, {
  filters: { cliente: { id: user.id }, tipo: 'COBRANCA_ASSINATURA' },
  fields: ['pagamento_id'], limit: 1000,
 });
 const notified = new Set(existing.map(n => Number(n.pagamento_id)));
 const service = strapi.service('api::notificacao.notificacao');
 const firstPayment = new Map();
 for (const pay of subscriptionPayments) {
  if (!pay.assinatura || notified.has(Number(pay.id))) continue;
  try {
   const subscription = pay.assinatura;
   if (!firstPayment.has(subscription.id)) {
    const oldest = await strapi.entityService.findMany('api::pagamento.pagamento', {
     filters: { assinatura: { id: subscription.id } }, sort: { createdAt: 'asc' }, limit: 1,
    });
    firstPayment.set(subscription.id, Number(oldest[0]?.id));
   }
   await service.criarCobrancaAssinatura({
    clienteId: user.id, assinaturaId: subscription.id, pagamentoId: pay.id,
    valor: pay.valor ?? subscription.valor_por_ciclo,
    lojaNome: pay.loja?.nome, primeiraCobranca: firstPayment.get(subscription.id) === Number(pay.id),
   });
   notified.add(Number(pay.id));
  } catch(error) {
   strapi.log.error(`Falha ao recuperar aviso da cobrança ${pay.id}: ${error.message}`);
  }
 }
};
const respond=async (ctx, handler)=>{
 const user=await getUser(ctx);
 if(!user){ ctx.status=401;ctx.body={error:{message:'Autenticação obrigatória'}};return; }
 try{ await handler(user); } catch(err){ strapi.log.error(`Notificações: ${err.message}`);ctx.status=500;ctx.body={error:{message:'Falha ao consultar notificações'}}; }
};
module.exports={
 async minhas(ctx){return respond(ctx,async user=>{
   try { await reconciliarCobrancas(user); } catch (error) { strapi.log.error(`Falha ao reconciliar notificações: ${error.message}`); }
   const rows=await strapi.entityService.findMany(UID,{filters:{cliente:{id:user.id}},sort:{createdAt:'desc'},limit:200});
   ctx.body={data:rows.map(n=>({id:n.id,title:n.titulo,body_text:n.mensagem,read:Boolean(n.lida),createdAt:n.createdAt,tipo:n.tipo}))};
 });},
 async contagem(ctx){return respond(ctx,async user=>{
   try { await reconciliarCobrancas(user); } catch (error) { strapi.log.error(`Falha ao reconciliar notificações: ${error.message}`); }
   const count=await strapi.entityService.count(UID,{filters:{cliente:{id:user.id},lida:false}});
   ctx.body={data:{nao_lidas:count}};
 });},
 async marcarLida(ctx){return respond(ctx,async user=>{
   const id=Number(ctx.params.id);if(!Number.isInteger(id)||id<1){ctx.status=400;return;}
   const notification=await strapi.entityService.findOne(UID,id,{populate:['cliente']});
   if(!notification||Number(notification.cliente?.id)!==Number(user.id)){ctx.status=404;ctx.body={error:{message:'Notificação não encontrada'}};return;}
   await strapi.entityService.update(UID,id,{data:{lida:true}});ctx.body={data:{id,lida:true}};
 });},
 async lerTodas(ctx){return respond(ctx,async user=>{
   await strapi.db.query(UID).updateMany({where:{cliente:user.id,lida:false},data:{lida:true}});
   ctx.body={data:{ok:true}};
 });},
};
