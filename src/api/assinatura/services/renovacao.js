'use strict';
const UID = 'api::assinatura.assinatura';
const PID = 'api::pagamento.pagamento';
const MS_DAY = 86400000;
const idOf = item => Number(item?.id || item?.data?.id || item || 0);
const nextCycle = (value, frequency) => {
  const dt = new Date(value);
  if (frequency === 'SEMANAL') dt.setUTCDate(dt.getUTCDate() + 7);
  else {
    const day = dt.getUTCDate(); dt.setUTCDate(1); dt.setUTCMonth(dt.getUTCMonth() + 1);
    const max = new Date(Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)).getUTCDate();
    dt.setUTCDate(Math.min(day,max));
  }
  return dt;
};
const charge = async (s, store, cycleDate) => {
  const due = new Date(new Date(cycleDate).getTime()+3*MS_DAY);
  const pay = await strapi.service('api::pagamento.pagamento').gerarPix({
    valor: s.valor_por_ciclo, loja: store.id, consumidor: idOf(s.cliente),
    referencia_pedido: `Assinatura #${s.id} - ${new Date(cycleDate).toISOString().slice(0,10)}`,
    chave_pix:store.chave_pix, nome_recebedor:store.nome_recebedor_pix,
    cidade_recebedor:store.cidade_recebedor_pix||'BRASILIA',
    data_vencimento:due.toISOString(),observacao:`Renovação ${s.periodicidade.toLowerCase()}`,
  }, { id:idOf(store.agricultor), loja:store, role:{name:'Agricultor'} });
  await strapi.entityService.update(PID,pay.id,{data:{assinatura:s.id}});
  // A notificação não pode impedir a cobrança de ser criada.
  try {
    await strapi.service('api::notificacao.notificacao').criarCobrancaAssinatura({
      clienteId:idOf(s.cliente), assinaturaId:s.id, pagamentoId:pay.id,
      valor:s.valor_por_ciclo,lojaNome:store.nome,primeiraCobranca:false
    });
  } catch(error){ strapi.log.error(`Cobrança ${pay.id}: falha ao criar notificação: ${error.message}`); }
  return pay;
};
module.exports = () => ({
  async processar() {
    const now = new Date();
    const subs = await strapi.entityService.findMany(UID,{filters:{status:'ATIVA'},populate:['cliente','loja','pagamentos'],limit:10000});
    for (const s of subs) {
      try {
        // Um ciclo aberto impede novas cobranças, evitando cobrança duplicada.
        const payments = [...(s.pagamentos||[])].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
        const latest = payments[0];
        if (latest && latest.status !== 'APROVADO') {
          const due = latest.data_vencimento ? new Date(latest.data_vencimento) : new Date(new Date(latest.createdAt).getTime()+3*MS_DAY);
          if (now > due) {
            await strapi.entityService.update(UID,s.id,{data:{status:'CANCELADA',motivo_cancelamento:'Cancelada automaticamente após 3 dias sem pagamento aprovado',cancelada_em:now.toISOString()}});
            strapi.log.info(`Assinatura ${s.id} cancelada: cobrança ${latest.id} sem aprovação em 3 dias.`);
          }
          continue;
        }
        if (!s.proxima_cobranca || new Date(s.proxima_cobranca)>now) continue;
        if (s.pular_proxima_cesta) {
          await strapi.entityService.update(UID,s.id,{data:{pular_proxima_cesta:false,proxima_cobranca:nextCycle(s.proxima_cobranca,s.periodicidade).toISOString()}});
          continue;
        }
        const store = await strapi.entityService.findOne('api::loja.loja',idOf(s.loja),{populate:['agricultor']});
        if (!store?.chave_pix) {strapi.log.warn(`Assinatura ${s.id} sem chave Pix; renovação adiada.`);continue;}
        await charge(s,store,s.proxima_cobranca);
        await strapi.entityService.update(UID,s.id,{data:{ultima_cobranca:now.toISOString(),proxima_cobranca:nextCycle(s.proxima_cobranca,s.periodicidade).toISOString()}});
      } catch(err) {strapi.log.error(`Falha na renovação da assinatura ${s.id}: ${err.message}`);}
    }
  },
});
