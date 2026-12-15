import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import { baixarCertificado, listarCertificados } from "./certificado-core";
import {
  aplicarPagamentoAprovado,
  assinaturaValida,
  buscarPagamentoRemoto,
  criarPreferenciaRemota,
  montarCorpoMatricula,
  montarPreferencia,
  type PedidoMemoria,
  type PreferenciaCheckout,
  type RepositorioPedidos,
} from "./mercadopago-core";

function assinatura(segredo: string, dataId: string, requestId: string, ts = "1700000000") {
  const manifesto = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac("sha256", segredo).update(manifesto).digest("hex");
  return { header: `ts=${ts},v1=${v1}`, requestId, dataId, segredo };
}

function memoria(pedido: PedidoMemoria): RepositorioPedidos & { pedido: PedidoMemoria; eventos: Set<string> } {
  const estado = {
    pedido,
    eventos: new Set<string>(),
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
      if (estado.eventos.has(paymentId)) return "duplicado";
      estado.eventos.add(paymentId);
      estado.pedido.paymentStatus = "paid";
      estado.pedido.pagamentoId = paymentId;
      return "ok";
    },
    async reivindicarMatricula() {
      if (estado.pedido.enrollmentStatus === "confirmed") return "ja_feita";
      if (estado.pedido.enrollmentStatus === "processing") return "em_andamento";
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

const corpo = montarCorpoMatricula({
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

test("assinatura inválida não passa", () => {
  const boa = assinatura("segredo", "99", "req-1");
  assert.equal(assinaturaValida(boa), true);
  assert.equal(assinaturaValida({ ...boa, segredo: "outro" }), false);
  assert.equal(assinaturaValida({ ...boa, segredo: "" }), false);
});

test("preferência usa o preço do servidor e não divide", async () => {
  const preferencia = montarPreferencia({
    titulo: "Reciclagem",
    centavos: 12000,
    orderId: "pedido-1",
    notificationUrl: "https://exemplo.test/webhook",
    retornoUrl: "https://exemplo.test/comprar/abc?retorno=1",
  });
  assert.equal(preferencia.items[0].unit_price, 120);
  assert.equal("marketplace_fee" in preferencia, false);
  let enviado = "";
  const url = await criarPreferenciaRemota(
    (async (_url, init) => {
      enviado = String(init?.body ?? "");
      return new Response(JSON.stringify({ init_point: "https://mp.test/pagar" }), { status: 201 });
    }) as typeof fetch,
    "token-teste",
    preferencia,
  );
  assert.equal(url, "https://mp.test/pagar");
  const corpoEnviado = JSON.parse(enviado) as PreferenciaCheckout;
  assert.equal(corpoEnviado.external_reference, "pedido-1");
  assert.equal(JSON.stringify(corpoEnviado).includes("financeiro"), false);
});

test("pagamento não aprovado não marca o pedido", async () => {
  const repo = memoria({
    id: "pedido-1",
    idcurso: "118",
    paymentStatus: "pending",
    enrollmentStatus: "not_requested",
    pagamentoId: null,
  });
  const resultado = await aplicarPagamentoAprovado({
    repo,
    pagamento: { ...pagamentoAprovado, status: "pending" },
    idcurso: "118",
    corpo,
    enviar: async () => ({ status: 201, token: "abc" }),
  });
  assert.equal(resultado.resultado, "nao_aprovado");
  assert.equal(repo.pedido.paymentStatus, "pending");
});

test("valor divergente é rejeitado", async () => {
  const repo = memoria({
    id: "pedido-1",
    idcurso: "118",
    paymentStatus: "pending",
    enrollmentStatus: "not_requested",
    pagamentoId: null,
  });
  const resultado = await aplicarPagamentoAprovado({
    repo,
    pagamento: { ...pagamentoAprovado, transaction_amount: 10 },
    idcurso: "118",
    corpo,
    enviar: async () => {
      throw new Error("não deveria chamar");
    },
  });
  assert.equal(resultado.resultado, "rejeitado");
  assert.equal(repo.pedido.paymentStatus, "pending");
});

test("pagamento aprovado duplicado não matricula de novo", async () => {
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
  const primeiro = await aplicarPagamentoAprovado({
    repo,
    pagamento: pagamentoAprovado,
    idcurso: "118",
    corpo,
    enviar,
  });
  const segundo = await aplicarPagamentoAprovado({
    repo,
    pagamento: pagamentoAprovado,
    idcurso: "118",
    corpo,
    enviar,
  });
  assert.equal(primeiro.resultado, "pago");
  assert.equal(segundo.resultado, "duplicado");
  assert.equal(chamadas, 1);
});

test("falha do Oráculo permite um retry", async () => {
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
    if (chamadas === 1) return { status: 500, token: "" };
    return { status: 201, token: "token-acesso" };
  };
  const falha = await aplicarPagamentoAprovado({
    repo,
    pagamento: pagamentoAprovado,
    idcurso: "118",
    corpo,
    enviar,
  });
  const retry = await aplicarPagamentoAprovado({
    repo,
    pagamento: pagamentoAprovado,
    idcurso: "118",
    corpo,
    enviar,
  });
  assert.equal(falha.resultado, "matricula_falhou");
  assert.equal(retry.resultado, "pago");
  assert.equal(chamadas, 2);
  assert.equal(repo.pedido.enrollmentStatus, "confirmed");
  assert.equal(JSON.stringify(corpo).includes("financeiro"), false);
});

test("consulta o pagamento na API e não usa um corpo solto", async () => {
  const fetchImpl = (async (url: string | URL) => {
    assert.match(String(url), /\/v1\/payments\/99$/);
    return new Response(
      JSON.stringify({
        id: 99,
        status: "approved",
        transaction_amount: 290,
        currency_id: "BRL",
        external_reference: "pedido-2",
      }),
      { status: 200 },
    );
  }) as typeof fetch;
  const pagamento = await buscarPagamentoRemoto(fetchImpl, "token-teste", "99");
  assert.equal(pagamento.transaction_amount, 290);
  assert.equal(pagamento.external_reference, "pedido-2");
});

test("certificado trata 403 e 404 e guarda o PDF", async () => {
  const lista = await listarCertificados({
    fetchImpl: (async () => new Response("", { status: 404 })) as typeof fetch,
    email: "a@example.com",
    senha: "1",
    cpf: "12345678909",
  });
  assert.equal(lista.http, 404);
  const cache = new Map<string, Buffer>();
  const pdf = Buffer.from("%PDF-1.4 teste");
  const baixado = await baixarCertificado({
    fetchImpl: (async () => new Response(pdf, { status: 200 })) as typeof fetch,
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
  assert.equal(baixado.http, 200);
  assert.equal(cache.size, 1);
  const negado = await baixarCertificado({
    fetchImpl: (async () => new Response("", { status: 403 })) as typeof fetch,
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
  assert.equal(negado.http, 403);
});
