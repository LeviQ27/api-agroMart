'use strict';
module.exports = {
  '*/15 * * * *': async ({ strapi }) => {
    await strapi.service('api::assinatura.renovacao').processar();
  },
};
