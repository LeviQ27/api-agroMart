"use strict";

const getAuthenticatedUser = async (ctx, strapi) => {
  const header = String(ctx.request?.header?.authorization || ctx.request?.header?.Authorization || '');
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  if (!match) return null;
  let decoded;
  try {
    decoded = await strapi.plugin('users-permissions').service('jwt').verify(match[1]);
  } catch (_) { return null; }
  const id = Number(decoded?.id);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const user = await strapi.entityService.findOne('plugin::users-permissions.user', id, { populate: ['endereco'] });
  return user && !user.blocked ? user : null;
};
module.exports = { getAuthenticatedUser };
