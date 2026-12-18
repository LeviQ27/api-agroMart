
'use strict';
module.exports = { routes: [
  { method:'GET', path:'/notificacoes/me', handler:'notificacao.minhas', config:{auth:false} },
  { method:'GET', path:'/notificacoes/me/contagem', handler:'notificacao.contagem', config:{auth:false} },
  { method:'PUT', path:'/notificacoes/me/:id/lida', handler:'notificacao.marcarLida', config:{auth:false} },
  { method:'PUT', path:'/notificacoes/me/ler-todas', handler:'notificacao.lerTodas', config:{auth:false} },
] };
