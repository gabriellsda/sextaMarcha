"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.publicSiteUrl = exports.mercadoPagoNotificationUrl = exports.oraculoSenha = exports.oraculoEmail = exports.mercadoPagoWebhookSecret = exports.mercadoPagoAccessToken = void 0;
exports.segredoObrigatorio = segredoObrigatorio;
const params_1 = require("firebase-functions/params");
/** Segredos só no ambiente das functions. Nenhum valor fica no código. */
exports.mercadoPagoAccessToken = (0, params_1.defineSecret)("MERCADOPAGO_ACCESS_TOKEN");
exports.mercadoPagoWebhookSecret = (0, params_1.defineSecret)("MERCADOPAGO_WEBHOOK_SECRET");
exports.oraculoEmail = (0, params_1.defineSecret)("ORACULO_EMAIL");
exports.oraculoSenha = (0, params_1.defineSecret)("ORACULO_SENHA");
exports.mercadoPagoNotificationUrl = (0, params_1.defineString)("MERCADOPAGO_NOTIFICATION_URL");
exports.publicSiteUrl = (0, params_1.defineString)("PUBLIC_SITE_URL");
function segredoObrigatorio(valor, nome) {
    const limpo = valor.trim();
    if (!limpo)
        throw new Error(`Segredo ausente: ${nome}`);
    return limpo;
}
