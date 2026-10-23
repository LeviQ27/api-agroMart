'use strict';
module.exports={routes:[
 {method:'POST',path:'/planos-gerenciar',handler:'plano.manageCreate',config:{auth:false}},
 {method:'PUT',path:'/planos-gerenciar/:id',handler:'plano.manageUpdate',config:{auth:false}}
]};
