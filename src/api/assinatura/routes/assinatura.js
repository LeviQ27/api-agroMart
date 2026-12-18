'use strict';
module.exports = { routes: [
 { method:'GET', path:'/assinaturas/me', handler:'assinatura.mine', config:{auth:false} },
 { method:'POST', path:'/assinaturas/contratar', handler:'assinatura.subscribe', config:{auth:false} },
 { method:'PUT', path:'/assinaturas/:id/pular', handler:'assinatura.skip', config:{auth:false} },
 { method:'PUT', path:'/assinaturas/:id/cancelar', handler:'assinatura.cancel', config:{auth:false} },
 { method:'GET', path:'/assinaturas/loja/:lojaId', handler:'assinatura.forStore', config:{auth:false} },
 { method:'POST', path:'/assinaturas/:id/gerar-cobranca', handler:'assinatura.renew', config:{auth:false} },
]};
