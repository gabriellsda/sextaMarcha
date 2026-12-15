import { defineSecret, defineString } from "firebase-functions/params";

/** Segredos só no ambiente das functions. Nenhum valor fica no código. */
export const mercadoPagoAccessToken = defineSecret("MERCADOPAGO_ACCESS_TOKEN");
export const mercadoPagoWebhookSecret = defineSecret("MERCADOPAGO_WEBHOOK_SECRET");
export const oraculoEmail = defineSecret("ORACULO_EMAIL");
export const oraculoSenha = defineSecret("ORACULO_SENHA");

export const mercadoPagoNotificationUrl = defineString("MERCADOPAGO_NOTIFICATION_URL");
export const publicSiteUrl = defineString("PUBLIC_SITE_URL");

export function segredoObrigatorio(valor: string, nome: string): string {
  const limpo = valor.trim();
  if (!limpo) throw new Error(`Segredo ausente: ${nome}`);
  return limpo;
}
