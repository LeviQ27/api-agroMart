// SSE authenticated by Authorization: Bearer <JWT>; no event payload contains private data.
'use strict';
module.exports = {
 async stream(ctx) {
  const bearer = String(ctx.request.headers.authorization || '');
  if (!bearer.startsWith('Bearer ')) return ctx.unauthorized('Autenticação necessária.');
  let user;
  try { const token = await strapi.plugin('users-permissions').service('jwt').verify(bearer.slice(7));
    user = await strapi.entityService.findOne('plugin::users-permissions.user',token.id,{populate:['role']});
  } catch (_) { return ctx.unauthorized('Token inválido.'); }
  if (!user) return ctx.unauthorized('Usuário desconhecido.');
  // A rota apenas sinaliza nomes de modelos alterados, sem IDs ou dados de pagamentos.
  // O acesso exige JWT válido; a autorização aos registros continua nos endpoints de dados.
  // Não rejeitar papel 'Authenticated', usado por instalações Strapi v4 com papel padrão.
  ctx.respond = false;
  const res = ctx.res;
  res.writeHead(200, {'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});
  res.write(': conectado\n\n');
  const push = info => { if(!res.writableEnded) res.write(`event: change\ndata: ${JSON.stringify(info)}\n\n`); };
  const ping = setInterval(() => {if(!res.writableEnded)res.write(': ping\n\n');},25000);
  strapi.agromartEvents.on('change',push);
  res.on('close',()=>{clearInterval(ping);strapi.agromartEvents.off('change',push);});
 }
};
