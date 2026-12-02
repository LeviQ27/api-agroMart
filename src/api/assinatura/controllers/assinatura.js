'use strict';
const UID='api::assinatura.assinatura';
const relationId=x=>Number(x?.id||x?.data?.id||x||0);
const getUser=async ctx=>{
 const value=ctx.request.header.authorization||'';
 if(!value.startsWith('Bearer ')) return null;
 try {
  const jwt=strapi.plugin('users-permissions').service('jwt');
  const decoded=await jwt.verify(value.slice(7));
  return await strapi.entityService.findOne('plugin::users-permissions.user',decoded.id,{populate:['role']});
 }catch(e){return null;}
};
const isFarmer=u=>['agricultor','produtor','gestor','farmer','producer','admin'].some(x=>String(u?.role?.name||u?.role?.type||'').toLowerCase().includes(x));
const ownedStore=async(user,lojaId)=>{
 const store=await strapi.entityService.findOne('api::loja.loja',lojaId,{populate:['agricultor']});
 if(!store||relationId(store.agricultor)!==Number(user.id)) throw Object.assign(new Error('Loja não pertence ao agricultor.'),{status:403});
 return store;
};
const run=async(ctx,fn)=>{try {const user=await getUser(ctx);if(!user)return ctx.unauthorized('Faça login.');ctx.body={data:await fn(user)};}catch(e){ctx.status=e.status||400;ctx.body={error:{message:e.message}};}};
const addCycle=(date,cycle)=>{const d=new Date(date);if(cycle==='SEMANAL')d.setUTCDate(d.getUTCDate()+7);else {const day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);const end=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,end));}return d.toISOString();};
const createCharge=async(subscription,user,store,primeiraCobranca=false)=>{
 if(!store.chave_pix)throw Object.assign(new Error('Cadastre a chave Pix da loja.'),{status:400});
 const payment=await strapi.service('api::pagamento.pagamento').gerarPix({
  valor:subscription.valor_por_ciclo,loja:store.id,consumidor:relationId(subscription.cliente),
  referencia_pedido:`Assinatura #${subscription.id} - ${new Date().toISOString().slice(0,10)}`,
  chave_pix:store.chave_pix,nome_recebedor:store.nome_recebedor_pix,
  cidade_recebedor:store.cidade_recebedor_pix||'BRASILIA',
  data_vencimento:new Date(Date.now()+3*24*60*60*1000).toISOString(),
  observacao:`Cobrança de assinatura ${subscription.periodicidade.toLowerCase()}`
 },{...user,loja:store});
 await strapi.entityService.update('api::pagamento.pagamento',payment.id,{data:{assinatura:subscription.id}});
 // A notificação é persistida como parte do resultado retornado ao aplicativo.
 let notification = null;
 let notificationError = null;
 try {
  notification = await strapi.service('api::notificacao.notificacao').criarCobrancaAssinatura({
   clienteId: relationId(subscription.cliente),
   assinaturaId: subscription.id,
   pagamentoId: payment.id,
   valor: subscription.valor_por_ciclo,
   lojaNome: store.nome,
   primeiraCobranca,
  });
 } catch (error) {
  notificationError = "Não foi possível registrar a notificação da assinatura.";
  strapi.log.error(`Cobrança ${payment.id}: falha ao criar notificação: ${error.stack || error.message}`);
 }
 return { payment, notification, notificationError };
};
module.exports={
 mine(ctx){return run(ctx,async u=>strapi.entityService.findMany(UID,{filters:{cliente:u.id},populate:['plano','loja','pagamentos'],sort:{createdAt:'desc'}}));},
 subscribe(ctx){return run(ctx,async u=>{
  if(isFarmer(u))throw Object.assign(new Error('Somente clientes podem assinar.'),{status:403});
  const planId=Number(ctx.request.body?.planoId);const lojaId=Number(ctx.request.body?.lojaId);
  if(!planId||!lojaId)throw new Error('Informe plano e loja.');
  const plan=await strapi.entityService.findOne('api::plano.plano',planId,{populate:['lojas']});
  if(!plan||!plan.publishedAt||!plan.lojas?.some(x=>x.id===lojaId))throw new Error('Plano não publicado ou não disponível nesta loja.');
  const store=await strapi.entityService.findOne('api::loja.loja',lojaId);
  if(!store?.publishedAt||!store.chave_pix)throw new Error('Loja indisponível ou sem chave Pix.');
  const existing=await strapi.entityService.findMany(UID,{filters:{cliente:u.id,loja:lojaId,plano:planId,status:'ATIVA'},limit:1});
  if(existing.length)throw new Error('Já existe assinatura ativa para esse plano.');
  const now=new Date().toISOString();const cycle=plan.periodicidade||'SEMANAL';
  const created=await strapi.entityService.create(UID,{data:{cliente:u.id,loja:lojaId,plano:planId,periodicidade:cycle,valor_por_ciclo:plan.valor,status:'ATIVA',proxima_cobranca:addCycle(now,cycle),ultima_cobranca:now}});
  try{const charge=await createCharge({...created,cliente:u.id},u,store,true);return {assinatura:created,pagamento:charge.payment,notificacao:charge.notification ? {id:charge.notification.id,titulo:charge.notification.titulo,mensagem:charge.notification.mensagem} : null,avisoNotificacao:charge.notificationError};}
  catch(e){await strapi.entityService.delete(UID,created.id);throw e;}
 });},
 skip(ctx){return run(ctx,async u=>{
  const s=await strapi.entityService.findOne(UID,ctx.params.id,{populate:['cliente']});
  if(!s||relationId(s.cliente)!==u.id)throw Object.assign(new Error('Assinatura não encontrada.'),{status:404});
  if(s.status!=='ATIVA')throw new Error('Assinatura cancelada.');
  return strapi.entityService.update(UID,s.id,{data:{pular_proxima_cesta:Boolean(ctx.request.body?.pular)}});
 });},
 cancel(ctx){return run(ctx,async u=>{
  const s=await strapi.entityService.findOne(UID,ctx.params.id,{populate:['cliente']});
  if(!s||relationId(s.cliente)!==u.id)throw Object.assign(new Error('Assinatura não encontrada.'),{status:404});
  return strapi.entityService.update(UID,s.id,{data:{status:'CANCELADA',motivo_cancelamento:'Cancelada pelo cliente',cancelada_em:new Date().toISOString()}});
 });},
 forStore(ctx){return run(ctx,async u=>{await ownedStore(u,ctx.params.lojaId);return strapi.entityService.findMany(UID,{filters:{loja:ctx.params.lojaId},populate:['plano','cliente','pagamentos']});});},
 renew(ctx){return run(ctx,async u=>{
  const s=await strapi.entityService.findOne(UID,ctx.params.id,{populate:['loja','cliente']});
  if(!s||!isFarmer(u))throw Object.assign(new Error('Não autorizado.'),{status:403});
  const store=await ownedStore(u,relationId(s.loja));
  if(s.status!=='ATIVA')throw new Error('Assinatura inativa.');
  if(new Date(s.proxima_cobranca)>new Date())throw new Error('Próximo ciclo ainda não venceu.');
  if(s.pular_proxima_cesta){await strapi.entityService.update(UID,s.id,{data:{pular_proxima_cesta:false,proxima_cobranca:addCycle(s.proxima_cobranca,s.periodicidade)}});return {pulada:true};}
  const old=await strapi.entityService.findMany('api::pagamento.pagamento',{filters:{assinatura:s.id,status:{$in:['PENDENTE','COMPROVANTE_ENVIADO']}},limit:1});
  if(old.length)throw new Error('Existe cobrança pendente para esta assinatura.');
  const charge=await createCharge(s,u,store);
  await strapi.entityService.update(UID,s.id,{data:{ultima_cobranca:new Date().toISOString(),proxima_cobranca:addCycle(s.proxima_cobranca,s.periodicidade)}});
  return {pagamento:charge.payment,notificacao:charge.notification ? {id:charge.notification.id,titulo:charge.notification.titulo,mensagem:charge.notification.mensagem} : null,avisoNotificacao:charge.notificationError};
 });}
};
