 'use strict';
module.exports = {
  async send(ctx) {
    const auth = ctx.request.header.authorization || '';
    if (!auth.startsWith('Bearer ')) return ctx.unauthorized('Login necessário.');
    let user;
    try {
      const token = await strapi.plugin('users-permissions').service('jwt').verify(auth.substring(7));
      user = await strapi.entityService.findOne('plugin::users-permissions.user', token.id, { populate: ['role', 'loja'] });
    } catch (error) { return ctx.unauthorized('Sessão inválida.'); }
    if (!user || user.blocked) return ctx.forbidden('Usuário não autorizado.');
    const owned = await strapi.entityService.findMany('api::loja.loja', {
      filters: { agricultor: user.id }, limit: 1,
    });
    if (!owned.length && !user.loja) return ctx.forbidden('Apenas produtores com loja podem enviar imagens.');
    const files = ctx.request.files?.files || ctx.request.files?.file || ctx.request.files?.imagem;
    if (!files) return ctx.badRequest('Nenhuma imagem recebida. Envie multipart/form-data com o campo files.');
    const list = Array.isArray(files) ? files : [files];
    if (list.length > 5) return ctx.badRequest('Envie no máximo cinco imagens.');
    for (const f of list) {
      if (!String(f.mimetype || f.type || '').startsWith('image/')) return ctx.badRequest('Somente imagens são aceitas.');
      if (Number(f.size) > 5 * 1024 * 1024) return ctx.badRequest('Cada imagem deve ter no máximo 5 MB.');
    }
    try {
      ctx.body = await strapi.plugin('upload').service('upload').upload({ data: {}, files: list });
    } catch (error) {
      strapi.log.error(`Falha no upload do produtor: ${error.message}`);
      return ctx.badRequest(`Falha ao armazenar imagem: ${error.message}`);
    }
  },
};
