'use strict';
const {createCoreController}=require('@strapi/strapi').factories;
const tokenUser=async ctx=>{
 const h=ctx.request.header.authorization||'';
 if(!h.startsWith('Bearer '))return null;
 try {const d=await strapi.plugin('users-permissions').service('jwt').verify(h.slice(7));return await strapi.entityService.findOne('plugin::users-permissions.user',d.id,{populate:['role']});}catch(e){return null;}
};
const validate=async(ctx,existingId)=>{
 const user=await tokenUser(ctx);if(!user)return ctx.unauthorized();
 // A propriedade da loja é a autorização decisiva, independente do nome da role.

 const body=ctx.request.body?.data||{};const lojaId=Number(body.lojaId);
 if(!lojaId)return ctx.badRequest('Informe lojaId.');
 const loja=await strapi.entityService.findOne('api::loja.loja',lojaId,{populate:['agricultor']});
 if(Number(loja?.agricultor?.id)!==user.id)return ctx.forbidden('Esta loja não pertence ao usuário.');
 if(existingId){const previous=await strapi.entityService.findOne('api::plano.plano',existingId,{populate:['lojas']});if(!previous?.lojas?.some(l=>l.id===lojaId))return ctx.forbidden();}
 const period=body.periodicidade;if(!['SEMANAL','MENSAL'].includes(period))return ctx.badRequest('Periodicidade inválida.');
 // O valor enviado pelo navegador não é fonte de verdade; recalculamos pelas cestas.
 const cestas=(Array.isArray(body.cestas)?body.cestas:[]).map(Number);
 if(cestas.length){const found=await strapi.entityService.findMany('api::cesta.cesta',{filters:{id:{$in:cestas},loja:lojaId}});if(found.length!==new Set(cestas).size)return ctx.badRequest('Cestas devem pertencer à loja.');}
 const desconto=Number(body.desconto_percentual ?? 0);
 if (!Number.isFinite(desconto) || desconto < 0 || desconto > 100) return ctx.badRequest('Desconto deve estar entre 0 e 100%.');
 let bruto=0;const itens=[];
 if (!cestas.length) return ctx.badRequest('Selecione ao menos uma cesta.');
 for (const cestaId of cestas) {
  const cesta=await strapi.entityService.findOne('api::cesta.cesta',cestaId,{populate:['loja']});
  if (!cesta || Number(cesta.loja?.id)!==lojaId) return ctx.badRequest('Cesta inválida para a loja.');
  if (Array.isArray(cesta.composicao) && cesta.composicao.length) {
   for (const item of cesta.composicao) {
    const id=Number(item.produtoId), quantidade=Number(item.quantidade);
    if (!Number.isInteger(id)||!Number.isFinite(quantidade)||quantidade<=0) return ctx.badRequest('Composição de cesta inválida.');
    const produto=await strapi.entityService.findOne('api::produto-avulso.produto-avulso',id,{populate:['loja']});
    if (!produto || Number(produto.loja?.id)!==lojaId) return ctx.badRequest('Produto da cesta não pertence à loja.');
    const preco=Number(produto.valor);
    if (!Number.isFinite(preco)||preco<0) return ctx.badRequest('Preço inválido na cesta.');
    bruto+=preco*quantidade;itens.push({cestaId,produtoId:id,quantidade,precoUnitario:preco});
   }
  } else {
   const preco=Number(cesta.valor);
   if (!Number.isFinite(preco)||preco<0) return ctx.badRequest('Valor de cesta inválido.');
   bruto+=preco;itens.push({cestaId,precoCesta:preco});
  }
 }
 const arredonda=v=>Math.round((v+Number.EPSILON)*100)/100;
 const original=arredonda(bruto);const economia=arredonda(bruto*desconto/100);
 const final=arredonda(original-economia);
 if(itens.length && final<=0)return ctx.badRequest('Valor final precisa ser positivo.');
 return {nome:String(body.nome||'').trim(),descricao:String(body.descricao||''),valor:final,valor_original:original,valor_economizado:economia,desconto_percentual:desconto,composicao:itens,periodicidade:period,quantidade_de_cestas:Number(body.quantidade_de_cestas|| (period==='SEMANAL'?1:4)),lojas:[lojaId],cestas,publishedAt:new Date().toISOString()};
};
module.exports=createCoreController('api::plano.plano',({strapi})=>({
 async manageCreate(ctx){const data=await validate(ctx);if(!data)return;ctx.body={data:await strapi.entityService.create('api::plano.plano',{data})};},
 async manageUpdate(ctx){const data=await validate(ctx,ctx.params.id);if(!data)return;ctx.body={data:await strapi.entityService.update('api::plano.plano',ctx.params.id,{data})};},
 async manageDelete(ctx){
  const user=await tokenUser(ctx);if(!user)return ctx.unauthorized();
  const id=Number(ctx.params.id),lojaId=Number(ctx.query.lojaId);
  const loja=await strapi.entityService.findOne('api::loja.loja',lojaId,{populate:['agricultor']});
  if(!loja||Number(loja.agricultor?.id)!==Number(user.id))return ctx.forbidden('Loja não autorizada.');
  const plano=await strapi.entityService.findOne('api::plano.plano',id,{populate:['lojas']});
  if(!plano||!plano.lojas?.some(l=>l.id===lojaId))return ctx.notFound();
  const used=await strapi.entityService.findMany('api::assinatura.assinatura',{filters:{plano:id},limit:1});
  if(used.length)return ctx.badRequest('Plano com assinaturas não pode ser excluído. Despublique-o.');
  ctx.body={data:await strapi.entityService.delete('api::plano.plano',id)};
 }
}));
