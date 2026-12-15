"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_crypto_1 = require("node:crypto");
const node_test_1 = __importDefault(require("node:test"));
const certificado_core_1 = require("./certificado-core");
const mercadopago_core_1 = require("./mercadopago-core");
function assinatura(segredo, dataId, requestId, ts = "1700000000") {
    const manifesto = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const v1 = (0, node_crypto_1.createHmac)("sha256", segredo).update(manifesto).digest("hex");
    return { header: `ts=${ts},v1=${v1}`, requestId, dataId, segredo };
}
function memoria(pedido) {
    const estado = {
        pedido,
        eventos: new Set(),
    };
    return {
        ...estado,
        async lerPedido() {
            return { ...estado.pedido };
        },
        async lerEvento(paymentId) {
            return estado.eventos.has(paymentId);
        },
        async marcarPago(_orderId, paymentId) {
            if (estado.eventos.has(paymentId))
                return "duplicado";
            estado.eventos.add(paymentId);
            estado.pedido.paymentStatus = "paid";
            estado.pedido.pagamentoId = paymentId;
            return "ok";
        },
        async reivindicarMatricula() {
            if (estado.pedido.enrollmentStatus === "confirmed")
                return "ja_feita";
            if (estado.pedido.enrollmentStatus === "processing")
                return "em_andamento";
            estado.pedido.enrollmentStatus = "processing";
            return "chamar";
        },
        async gravarMatricula() {
            estado.pedido.enrollmentStatus = "confirmed";
        },
        async gravarFalhaMatricula() {
            estado.pedido.enrollmentStatus = "failed";
        },
    };
}
const pagamentoAprovado = {
    id: "99",
    status: "approved",
    transaction_amount: 120,
    currency_id: "BRL",
    external_reference: "pedido-1",
};
const corpo = (0, mercadopago_core_1.montarCorpoMatricula)({
    idoferta: "204",
    idcurso: "118",
    idcfc: "4201",
    idturma: "682",
    idatendente: "7",
    documento: "12345678909",
    nome: "Aluno Exemplo",
    email: "aluno.exemplo@example.com",
    celular: "11900000000",
    dataNasc: "1990-01-15",
    rg: "",
    cnh: "123456789",
    categoria: "B",
    renach: "",
    cep: "01001000",
    endereco: "Rua Exemplo",
    numero: "100",
    bairro: "Centro",
    cidade: "São Paulo",
    estado: "SP",
});
(0, node_test_1.default)("assinatura inválida não passa", () => {
    const boa = assinatura("segredo", "99", "req-1");
    strict_1.default.equal((0, mercadopago_core_1.assinaturaValida)(boa), true);
    strict_1.default.equal((0, mercadopago_core_1.assinaturaValida)({ ...boa, segredo: "outro" }), false);
    strict_1.default.equal((0, mercadopago_core_1.assinaturaValida)({ ...boa, segredo: "" }), false);
});
(0, node_test_1.default)("preferência usa o preço do servidor e não divide", async () => {
    const preferencia = (0, mercadopago_core_1.montarPreferencia)({
        titulo: "Reciclagem",
        centavos: 12000,
        orderId: "pedido-1",
        notificationUrl: "https://exemplo.test/webhook",
        retornoUrl: "https://exemplo.test/comprar/abc?retorno=1",
    });
    strict_1.default.equal(preferencia.items[0].unit_price, 120);
    strict_1.default.equal("marketplace_fee" in preferencia, false);
    let enviado = "";
    const url = await (0, mercadopago_core_1.criarPreferenciaRemota)((async (_url, init) => {
        enviado = String(init?.body ?? "");
        return new Response(JSON.stringify({ init_point: "https://mp.test/pagar" }), { status: 201 });
    }), "token-teste", preferencia);
    strict_1.default.equal(url, "https://mp.test/pagar");
    const corpoEnviado = JSON.parse(enviado);
    strict_1.default.equal(corpoEnviado.external_reference, "pedido-1");
    strict_1.default.equal(JSON.stringify(corpoEnviado).includes("financeiro"), false);
});
(0, node_test_1.default)("pagamento não aprovado não marca o pedido", async () => {
    const repo = memoria({
        id: "pedido-1",
        idcurso: "118",
        paymentStatus: "pending",
        enrollmentStatus: "not_requested",
        pagamentoId: null,
    });
    const resultado = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo,
        pagamento: { ...pagamentoAprovado, status: "pending" },
        idcurso: "118",
        corpo,
        enviar: async () => ({ status: 201, token: "abc" }),
    });
    strict_1.default.equal(resultado.resultado, "nao_aprovado");
    strict_1.default.equal(repo.pedido.paymentStatus, "pending");
});
(0, node_test_1.default)("valor divergente é rejeitado", async () => {
    const repo = memoria({
        id: "pedido-1",
        idcurso: "118",
        paymentStatus: "pending",
        enrollmentStatus: "not_requested",
        pagamentoId: null,
    });
    const resultado = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo,
        pagamento: { ...pagamentoAprovado, transaction_amount: 10 },
        idcurso: "118",
        corpo,
        enviar: async () => {
            throw new Error("não deveria chamar");
        },
    });
    strict_1.default.equal(resultado.resultado, "rejeitado");
    strict_1.default.equal(repo.pedido.paymentStatus, "pending");
});
(0, node_test_1.default)("pagamento aprovado duplicado não matricula de novo", async () => {
    const repo = memoria({
        id: "pedido-1",
        idcurso: "118",
        paymentStatus: "pending",
        enrollmentStatus: "not_requested",
        pagamentoId: null,
    });
    let chamadas = 0;
    const enviar = async () => {
        chamadas += 1;
        return { status: 201, token: "token-acesso" };
    };
    const primeiro = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo,
        pagamento: pagamentoAprovado,
        idcurso: "118",
        corpo,
        enviar,
    });
    const segundo = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo,
        pagamento: pagamentoAprovado,
        idcurso: "118",
        corpo,
        enviar,
    });
    strict_1.default.equal(primeiro.resultado, "pago");
    strict_1.default.equal(segundo.resultado, "duplicado");
    strict_1.default.equal(chamadas, 1);
});
(0, node_test_1.default)("falha do Oráculo permite um retry", async () => {
    const repo = memoria({
        id: "pedido-1",
        idcurso: "118",
        paymentStatus: "pending",
        enrollmentStatus: "not_requested",
        pagamentoId: null,
    });
    let chamadas = 0;
    const enviar = async () => {
        chamadas += 1;
        if (chamadas === 1)
            return { status: 500, token: "" };
        return { status: 201, token: "token-acesso" };
    };
    const falha = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo,
        pagamento: pagamentoAprovado,
        idcurso: "118",
        corpo,
        enviar,
    });
    const retry = await (0, mercadopago_core_1.aplicarPagamentoAprovado)({
        repo,
        pagamento: pagamentoAprovado,
        idcurso: "118",
        corpo,
        enviar,
    });
    strict_1.default.equal(falha.resultado, "matricula_falhou");
    strict_1.default.equal(retry.resultado, "pago");
    strict_1.default.equal(chamadas, 2);
    strict_1.default.equal(repo.pedido.enrollmentStatus, "confirmed");
    strict_1.default.equal(JSON.stringify(corpo).includes("financeiro"), false);
});
(0, node_test_1.default)("consulta o pagamento na API e não usa um corpo solto", async () => {
    const fetchImpl = (async (url) => {
        strict_1.default.match(String(url), /\/v1\/payments\/99$/);
        return new Response(JSON.stringify({
            id: 99,
            status: "approved",
            transaction_amount: 290,
            currency_id: "BRL",
            external_reference: "pedido-2",
        }), { status: 200 });
    });
    const pagamento = await (0, mercadopago_core_1.buscarPagamentoRemoto)(fetchImpl, "token-teste", "99");
    strict_1.default.equal(pagamento.transaction_amount, 290);
    strict_1.default.equal(pagamento.external_reference, "pedido-2");
});
(0, node_test_1.default)("certificado trata 403 e 404 e guarda o PDF", async () => {
    const lista = await (0, certificado_core_1.listarCertificados)({
        fetchImpl: (async () => new Response("", { status: 404 })),
        email: "a@example.com",
        senha: "1",
        cpf: "12345678909",
    });
    strict_1.default.equal(lista.http, 404);
    const cache = new Map();
    const pdf = Buffer.from("%PDF-1.4 teste");
    const baixado = await (0, certificado_core_1.baixarCertificado)({
        fetchImpl: (async () => new Response(pdf, { status: 200 })),
        cache: {
            async ler(caminho) {
                return cache.get(caminho) ?? null;
            },
            async gravar(caminho, bytes) {
                cache.set(caminho, bytes);
            },
        },
        email: "a@example.com",
        senha: "1",
        cpf: "12345678909",
        orderId: "abc",
        idmatricula: "295238",
        idfolha: "40",
    });
    strict_1.default.equal(baixado.http, 200);
    strict_1.default.equal(cache.size, 1);
    const negado = await (0, certificado_core_1.baixarCertificado)({
        fetchImpl: (async () => new Response("", { status: 403 })),
        cache: {
            async ler() {
                return null;
            },
            async gravar() {
                throw new Error("não grava");
            },
        },
        email: "a@example.com",
        senha: "1",
        cpf: "12345678909",
        orderId: "abc",
        idmatricula: "1",
        idfolha: "2",
    });
    strict_1.default.equal(negado.http, 403);
});
