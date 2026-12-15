import { onCall, onRequest, HttpsError } from "firebase-functions/v2/https";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";

import { resolverPedidoDoToken } from "./checkout";
import {
  aplicarPagamentoAprovado,
  assinaturaValida,
  buscarPagamentoRemoto,
  criarPreferenciaRemota,
  montarCorpoMatricula,
  montarPreferencia,
  type RepositorioPedidos,
} from "./mercadopago-core";
import { baixarCertificado, listarCertificados } from "./certificado-core";
import { credencialDoAmbiente, enviarMatricula } from "./oraculo-matricula";
import { precoDoCurso } from "./precos-venda";
import {
  mercadoPagoAccessToken,
  mercadoPagoNotificationUrl,
  mercadoPagoWebhookSecret,
  oraculoEmail,
  oraculoSenha,
  publicSiteUrl,
  segredoObrigatorio,
} from "./segredos";

const db = getFirestore();
const opcoes = {
  region: "southamerica-east1" as const,
  enforceAppCheck: true,
  maxInstances: 10,
};

function idCursoDoPedido(order: FirebaseFirestore.DocumentData): string {
  const integration = order["integration"];
  if (integration && typeof integration === "object" && !Array.isArray(integration)) {
    const id = (integration as { idcurso?: unknown }).idcurso;
    if (typeof id === "string" && id) return id;
  }
  return "";
}

function repo(): RepositorioPedidos {
  return {
    async lerPedido(orderId) {
      const snap = await db.collection("orders").doc(orderId).get();
      const data = snap.data();
      if (!data) return null;
      const status = data["enrollmentStatus"];
      return {
        id: orderId,
        idcurso: idCursoDoPedido(data),
        paymentStatus: data["paymentStatus"] === "paid" ? "paid" : "pending",
        enrollmentStatus:
          status === "processing" || status === "confirmed" || status === "failed"
            ? status
            : "not_requested",
        pagamentoId: typeof data["gatewayPaymentId"] === "string" ? data["gatewayPaymentId"] : null,
      };
    },
    async lerEvento(paymentId) {
      const snap = await db.collection("paymentEvents").doc(paymentId).get();
      return snap.exists;
    },
    async marcarPago(orderId, paymentId, centavos) {
      const orderRef = db.collection("orders").doc(orderId);
      const eventRef = db.collection("paymentEvents").doc(paymentId);
      return db.runTransaction(async (tx) => {
        const [orderSnap, eventSnap] = await Promise.all([tx.get(orderRef), tx.get(eventRef)]);
        if (eventSnap.exists) return "duplicado" as const;
        if (!orderSnap.exists) throw new HttpsError("not-found", "Pedido indisponível.");
        tx.update(orderRef, {
          paymentStatus: "paid",
          gateway: "mercadopago",
          gatewayPaymentId: paymentId,
          paymentConfirmedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
        tx.create(eventRef, {
          orderId,
          type: "mercadopago_approved",
          amountCents: centavos,
          currency: "BRL",
          createdAt: FieldValue.serverTimestamp(),
        });
        return "ok" as const;
      });
    },
    async reivindicarMatricula(orderId) {
      const ref = db.collection("orders").doc(orderId);
      return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const status = snap.data()?.["enrollmentStatus"];
        if (status === "confirmed") return "ja_feita" as const;
        if (status === "processing") return "em_andamento" as const;
        tx.update(ref, {
          enrollmentStatus: "processing",
          updatedAt: FieldValue.serverTimestamp(),
        });
        return "chamar" as const;
      });
    },
    async gravarMatricula(orderId, http, token) {
      await db.collection("orders").doc(orderId).update({
        enrollmentStatus: "confirmed",
        acessoToken: token,
        matriculaHttp: http,
        updatedAt: FieldValue.serverTimestamp(),
      });
    },
    async gravarFalhaMatricula(orderId) {
      await db.collection("orders").doc(orderId).update({
        enrollmentStatus: "failed",
        updatedAt: FieldValue.serverTimestamp(),
      });
    },
  };
}

function corpoDoPedido(
  order: FirebaseFirestore.DocumentData,
  student: FirebaseFirestore.DocumentData,
) {
  const integration = order["integration"] as Record<string, unknown>;
  const address = (student["address"] ?? {}) as Record<string, unknown>;
  return montarCorpoMatricula({
    idoferta: String(integration["idoferta"] ?? ""),
    idcurso: String(integration["idcurso"] ?? ""),
    idcfc: String(integration["idcfc"] ?? ""),
    idturma: String(integration["idturma"] ?? ""),
    idatendente: String(integration["idatendente"] ?? ""),
    documento: String(student["document"] ?? ""),
    nome: String(student["fullName"] ?? ""),
    email: String(student["email"] ?? ""),
    celular: String(student["phone"] ?? ""),
    dataNasc: String(student["dateOfBirth"] ?? ""),
    rg: String(student["rg"] ?? ""),
    cnh: String(student["cnh"] ?? ""),
    categoria: String(student["cnhCategory"] ?? ""),
    renach: String(student["renach"] ?? ""),
    cep: String(address["zipCode"] ?? ""),
    endereco: String(address["street"] ?? ""),
    numero: String(address["number"] ?? ""),
    bairro: String(address["district"] ?? ""),
    cidade: String(address["city"] ?? ""),
    estado: String(address["state"] ?? ""),
  });
}

export const createMercadoPagoCheckout = onCall(
  { ...opcoes, secrets: [mercadoPagoAccessToken] },
  async (request) => {
    const token = typeof request.data?.token === "string" ? request.data.token : "";
    const orderId = await resolverPedidoDoToken(token);
    const orderSnap = await db.collection("orders").doc(orderId).get();
    const order = orderSnap.data();
    if (!order || order["paymentStatus"] !== "pending") {
      throw new HttpsError("failed-precondition", "Pedido indisponível.");
    }
    const idcurso = idCursoDoPedido(order);
    const preco = precoDoCurso(idcurso);
    if (preco == null || order["amountCents"] !== preco) {
      throw new HttpsError("failed-precondition", "Preço a confirmar.");
    }
    let accessToken = "";
    let notificationUrl = "";
    let site = "";
    try {
      accessToken = segredoObrigatorio(mercadoPagoAccessToken.value(), "MERCADOPAGO_ACCESS_TOKEN");
      notificationUrl = segredoObrigatorio(mercadoPagoNotificationUrl.value(), "MERCADOPAGO_NOTIFICATION_URL");
      site = segredoObrigatorio(publicSiteUrl.value(), "PUBLIC_SITE_URL").replace(/\/$/, "");
    } catch {
      throw new HttpsError("failed-precondition", "Pagamento indisponível.");
    }
    const preferencia = montarPreferencia({
      titulo: String(order["courseTitle"] ?? "Curso"),
      centavos: preco,
      orderId,
      notificationUrl,
      retornoUrl: `${site}/comprar/${token}?retorno=1`,
    });
    if ("marketplace_fee" in preferencia) {
      throw new HttpsError("failed-precondition", "Pagamento indisponível.");
    }
    try {
      const url = await criarPreferenciaRemota(fetch, accessToken, preferencia);
      return { url };
    } catch {
      throw new HttpsError("failed-precondition", "Pagamento indisponível.");
    }
  },
);

export const mercadoPagoWebhook = onRequest(
  {
    region: "southamerica-east1",
    maxInstances: 10,
    secrets: [mercadoPagoAccessToken, mercadoPagoWebhookSecret, oraculoEmail, oraculoSenha],
  },
  async (req, res) => {
    const dataId = String(req.query["data.id"] ?? "");
    const header = String(req.header("x-signature") ?? "");
    const requestId = String(req.header("x-request-id") ?? "");
    let segredo = "";
    let accessToken = "";
    try {
      segredo = segredoObrigatorio(mercadoPagoWebhookSecret.value(), "MERCADOPAGO_WEBHOOK_SECRET");
      accessToken = segredoObrigatorio(mercadoPagoAccessToken.value(), "MERCADOPAGO_ACCESS_TOKEN");
    } catch {
      res.status(503).json({ ok: false });
      return;
    }
    if (!assinaturaValida({ header, requestId, dataId, segredo })) {
      res.status(401).json({ ok: false });
      return;
    }
    let pagamento;
    try {
      pagamento = await buscarPagamentoRemoto(fetch, accessToken, dataId);
    } catch {
      res.status(422).json({ ok: false });
      return;
    }
    if (pagamento.id !== dataId) {
      res.status(422).json({ ok: false });
      return;
    }
    const orderId = pagamento.external_reference?.trim() ?? "";
    const orderSnap = orderId ? await db.collection("orders").doc(orderId).get() : null;
    const order = orderSnap?.data();
    if (!order) {
      res.status(422).json({ ok: false });
      return;
    }
    const idcurso = idCursoDoPedido(order);
    const preco = precoDoCurso(idcurso);
    if (preco == null || order["amountCents"] !== preco) {
      res.status(422).json({ ok: false });
      return;
    }
    const studentSnap = await db.collection("students").doc(orderId).get();
    const student = studentSnap.data();
    if (!student) {
      res.status(422).json({ ok: false });
      return;
    }
    let corpo;
    try {
      corpo = corpoDoPedido(order, student);
    } catch {
      res.status(422).json({ ok: false });
      return;
    }
    const credencial = credencialDoAmbiente({
      ...process.env,
      ORACULO_EMAIL: oraculoEmail.value(),
      ORACULO_SENHA: oraculoSenha.value(),
    });
    if (!credencial) {
      res.status(503).json({ ok: false });
      return;
    }
    const resultado = await aplicarPagamentoAprovado({
      repo: repo(),
      pagamento,
      idcurso,
      corpo,
      enviar: async (body) => {
        const resposta = await enviarMatricula(body, credencial);
        const token =
          resposta.body &&
          typeof resposta.body === "object" &&
          typeof (resposta.body as { token?: unknown }).token === "string"
            ? (resposta.body as { token: string }).token
            : "";
        return { status: resposta.status, token };
      },
    });
    const http =
      resultado.resultado === "rejeitado" ? 422 : resultado.resultado === "matricula_falhou" ? 503 : 200;
    res.status(http).json({ ok: http === 200, resultado: resultado.resultado });
  },
);

export const consultarCertificado = onCall(
  { ...opcoes, secrets: [oraculoEmail, oraculoSenha] },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Entre na sua conta.");
    const orderId = typeof request.data?.orderId === "string" ? request.data.orderId : "";
    const modo = request.data?.modo === "baixar" ? "baixar" : "listar";
    if (!/^[a-f0-9]{64}$/.test(orderId)) throw new HttpsError("invalid-argument", "Pedido inválido.");
    const orderSnap = await db.collection("orders").doc(orderId).get();
    const order = orderSnap.data();
    if (!order || order["partnerId"] !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Pedido indisponível.");
    }
    const student = (await db.collection("students").doc(orderId).get()).data();
    const cpf = String(student?.["document"] ?? "").replace(/\D/g, "");
    if (!/^\d{11}$/.test(cpf)) throw new HttpsError("failed-precondition", "Pedido indisponível.");
    let email = "";
    let senha = "";
    try {
      email = segredoObrigatorio(oraculoEmail.value(), "ORACULO_EMAIL");
      senha = segredoObrigatorio(oraculoSenha.value(), "ORACULO_SENHA");
    } catch {
      throw new HttpsError("failed-precondition", "Certificado indisponível.");
    }
    if (modo === "listar") {
      const lista = await listarCertificados({ fetchImpl: fetch, email, senha, cpf });
      return { http: lista.http, itens: lista.itens };
    }
    const idmatricula = typeof request.data?.idmatricula === "string" ? request.data.idmatricula : "";
    const idfolha = typeof request.data?.idfolha === "string" ? request.data.idfolha : "";
    const bucket = getStorage().bucket();
    const arquivo = await baixarCertificado({
      fetchImpl: fetch,
      email,
      senha,
      cpf,
      orderId,
      idmatricula,
      idfolha,
      cache: {
        async ler(caminho) {
          const file = bucket.file(caminho);
          const [exists] = await file.exists();
          if (!exists) return null;
          const [buf] = await file.download();
          return buf;
        },
        async gravar(caminho, bytes) {
          await bucket.file(caminho).save(bytes, { contentType: "application/pdf" });
        },
      },
    });
    if (arquivo.http === 403 || arquivo.http === 404) return { http: arquivo.http };
    if (!arquivo.pdf) throw new HttpsError("failed-precondition", "Certificado indisponível.");
    return { http: arquivo.http, pdfBase64: arquivo.pdf.toString("base64") };
  },
);
