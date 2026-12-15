"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consultarCertificado = exports.mercadoPagoWebhook = exports.createMercadoPagoCheckout = void 0;
const https_1 = require("firebase-functions/v2/https");
const firestore_1 = require("firebase-admin/firestore");
const storage_1 = require("firebase-admin/storage");
const checkout_1 = require("./checkout");
const mercadopago_core_1 = require("./mercadopago-core");
const certificado_core_1 = require("./certificado-core");
const oraculo_matricula_1 = require("./oraculo-matricula");
const precos_venda_1 = require("./precos-venda");
const segredos_1 = require("./segredos");
const db = (0, firestore_1.getFirestore)();
const opcoes = {
    region: "southamerica-east1",
    enforceAppCheck: true,
    maxInstances: 10,
};
function idCursoDoPedido(order) {
    const integration = order["integration"];
    if (integration && typeof integration === "object" && !Array.isArray(integration)) {
        const id = integration.idcurso;
        if (typeof id === "string" && id)
            return id;
    }
    return "";
}
function repo() {
    return {
        async lerPedido(orderId) {
            const snap = await db.collection("orders").doc(orderId).get();
            const data = snap.data();
            if (!data)
                return null;
            const status = data["enrollmentStatus"];
            return {
                id: orderId,
                idcurso: idCursoDoPedido(data),
                paymentStatus: data["paymentStatus"] === "paid" ? "paid" : "pending",
                enrollmentStatus: status === "processing" || status === "confirmed" || status === "failed"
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
                if (eventSnap.exists)
                    return "duplicado";
                if (!orderSnap.exists)
                    throw new https_1.HttpsError("not-found", "Pedido indisponível.");
                tx.update(orderRef, {
                    paymentStatus: "paid",
                    gateway: "mercadopago",
                    gatewayPaymentId: paymentId,
                    paymentConfirmedAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
                tx.create(eventRef, {
                    orderId,
                    type: "mercadopago_approved",
                    amountCents: centavos,
                    currency: "BRL",
                    createdAt: firestore_1.FieldValue.serverTimestamp(),
                });
                return "ok";
            });
        },
        async reivindicarMatricula(orderId) {
            const ref = db.collection("orders").doc(orderId);
            return db.runTransaction(async (tx) => {
                const snap = await tx.get(ref);
                const status = snap.data()?.["enrollmentStatus"];
                if (status === "confirmed")
                    return "ja_feita";
                if (status === "processing")
                    return "em_andamento";
                tx.update(ref, {
                    enrollmentStatus: "processing",
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
                return "chamar";
            });
        },
        async gravarMatricula(orderId, http, token) {
            await db.collection("orders").doc(orderId).update({
                enrollmentStatus: "confirmed",
                acessoToken: token,
                matriculaHttp: http,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
        },
        async gravarFalhaMatricula(orderId) {
            await db.collection("orders").doc(orderId).update({
                enrollmentStatus: "failed",
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            });
        },
    };
}
function corpoDoPedido(order, student) {
    const integration = order["integration"];
    const address = (student["address"] ?? {});
    return (0, mercadopago_core_1.montarCorpoMatricula)({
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
exports.createMercadoPagoCheckout = (0, https_1.onCall)({ ...opcoes, secrets: [segredos_1.mercadoPagoAccessToken] }, async (request) => {
    const token = typeof request.data?.token === "string" ? request.data.token : "";
    const orderId = await (0, checkout_1.resolverPedidoDoToken)(token);
    const orderSnap = await db.collection("orders").doc(orderId).get();
    const order = orderSnap.data();
    if (!order || order["paymentStatus"] !== "pending") {
        throw new https_1.HttpsError("failed-precondition", "Pedido indisponível.");
    }
    const idcurso = idCursoDoPedido(order);
    const preco = (0, precos_venda_1.precoDoCurso)(idcurso);
    if (preco == null || order["amountCents"] !== preco) {
        throw new https_1.HttpsError("failed-precondition", "Preço a confirmar.");
    }
    let accessToken = "";
    let notificationUrl = "";
    let site = "";
    try {
        accessToken = (0, segredos_1.segredoObrigatorio)(segredos_1.mercadoPagoAccessToken.value(), "MERCADOPAGO_ACCESS_TOKEN");
        notificationUrl = (0, segredos_1.segredoObrigatorio)(segredos_1.mercadoPagoNotificationUrl.value(), "MERCADOPAGO_NOTIFICATION_URL");
        site = (0, segredos_1.segredoObrigatorio)(segredos_1.publicSiteUrl.value(), "PUBLIC_SITE_URL").replace(/\/$/, "");
    }
    catch {
        throw new https_1.HttpsError("failed-precondition", "Pagamento indisponível.");
    }
    const preferencia = (0, mercadopago_core_1.montarPreferencia)({
        titulo: String(order["courseTitle"] ?? "Curso"),
        centavos: preco,
        orderId,
        notificationUrl,
        retornoUrl: `${site}/comprar/${token}?retorno=1`,
    });
    if ("marketplace_fee" in preferencia) {
        throw new https_1.HttpsError("failed-precondition", "Pagamento indisponível.");
    }
    try {
        const url = await (0, mercadopago_core_1.criarPreferenciaRemota)(fetch, accessToken, preferencia);
        return { url };
    }
    catch {
        throw new https_1.HttpsError("failed-precondition", "Pagamento indisponível.");
    }
});
exports.mercadoPagoWebhook = (0, https_1.onRequest)({
    region: "southamerica-east1",
    maxInstances: 10,
    secrets: [segredos_1.mercadoPagoAccessToken, segredos_1.mercadoPagoWebhookSecret, segredos_1.oraculoEmail, segredos_1.oraculoSenha],
}, async (req, res) => {
    const dataId = String(req.query["data.id"] ?? "");
    const header = String(req.header("x-signature") ?? "");
    const requestId = String(req.header("x-request-id") ?? "");
    let segredo = "";
    let accessToken = "";
    try {
        segredo = (0, segredos_1.segredoObrigatorio)(segredos_1.mercadoPagoWebhookSecret.value(), "MERCADOPAGO_WEBHOOK_SECRET");
        accessToken = (0, segredos_1.segredoObrigatorio)(segredos_1.mercadoPagoAccessToken.value(), "MERCADOPAGO_ACCESS_TOKEN");
    }
    catch {
        res.status(503).json({ ok: false });
        return;
    }
    if (!(0, mercadopago_core_1.assinaturaValida)({ header, requestId, dataId, segredo })) {
        res.status(401).json({ ok: false });
        return;
    }
    let pagamento;
    try {
        pagamento = await (0, mercadopago_core_1.buscarPagamentoRemoto)(fetch, accessToken, dataId);
    }
    catch {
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
    const preco = (0, precos_venda_1.precoDoCurso)(idcurso);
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
    }
    catch {
        res.status(422).json({ ok: false });
        return;
    }
    const credencial = (0, oraculo_matricula_1.credencialDoAmbiente)({
        ...process.env,
        ORACULO_EMAIL: segredos_1.oraculoEmail.value(),
        ORACULO_SENHA: segredos_1.oraculoSenha.value(),
    });
    if (!credencial) {
        res.status(503).json({ ok: false });
        return;
    }
    const resultado = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo: repo(),
        pagamento,
        idcurso,
        corpo,
        enviar: async (body) => {
            const resposta = await (0, oraculo_matricula_1.enviarMatricula)(body, credencial);
            const token = resposta.body &&
                typeof resposta.body === "object" &&
                typeof resposta.body.token === "string"
                ? resposta.body.token
                : "";
            return { status: resposta.status, token };
        },
    });
    const http = resultado.resultado === "rejeitado" ? 422 : resultado.resultado === "matricula_falhou" ? 503 : 200;
    res.status(http).json({ ok: http === 200, resultado: resultado.resultado });
});
exports.consultarCertificado = (0, https_1.onCall)({ ...opcoes, secrets: [segredos_1.oraculoEmail, segredos_1.oraculoSenha] }, async (request) => {
    if (!request.auth)
        throw new https_1.HttpsError("unauthenticated", "Entre na sua conta.");
    const orderId = typeof request.data?.orderId === "string" ? request.data.orderId : "";
    const modo = request.data?.modo === "baixar" ? "baixar" : "listar";
    if (!/^[a-f0-9]{64}$/.test(orderId))
        throw new https_1.HttpsError("invalid-argument", "Pedido inválido.");
    const orderSnap = await db.collection("orders").doc(orderId).get();
    const order = orderSnap.data();
    if (!order || order["partnerId"] !== request.auth.uid) {
        throw new https_1.HttpsError("permission-denied", "Pedido indisponível.");
    }
    const student = (await db.collection("students").doc(orderId).get()).data();
    const cpf = String(student?.["document"] ?? "").replace(/\D/g, "");
    if (!/^\d{11}$/.test(cpf))
        throw new https_1.HttpsError("failed-precondition", "Pedido indisponível.");
    let email = "";
    let senha = "";
    try {
        email = (0, segredos_1.segredoObrigatorio)(segredos_1.oraculoEmail.value(), "ORACULO_EMAIL");
        senha = (0, segredos_1.segredoObrigatorio)(segredos_1.oraculoSenha.value(), "ORACULO_SENHA");
    }
    catch {
        throw new https_1.HttpsError("failed-precondition", "Certificado indisponível.");
    }
    if (modo === "listar") {
        const lista = await (0, certificado_core_1.listarCertificados)({ fetchImpl: fetch, email, senha, cpf });
        return { http: lista.http, itens: lista.itens };
    }
    const idmatricula = typeof request.data?.idmatricula === "string" ? request.data.idmatricula : "";
    const idfolha = typeof request.data?.idfolha === "string" ? request.data.idfolha : "";
    const bucket = (0, storage_1.getStorage)().bucket();
    const arquivo = await (0, certificado_core_1.baixarCertificado)({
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
                if (!exists)
                    return null;
                const [buf] = await file.download();
                return buf;
            },
            async gravar(caminho, bytes) {
                await bucket.file(caminho).save(bytes, { contentType: "application/pdf" });
            },
        },
    });
    if (arquivo.http === 403 || arquivo.http === 404)
        return { http: arquivo.http };
    if (!arquivo.pdf)
        throw new https_1.HttpsError("failed-precondition", "Certificado indisponível.");
    return { http: arquivo.http, pdfBase64: arquivo.pdf.toString("base64") };
});
