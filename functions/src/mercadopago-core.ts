import { createHmac, timingSafeEqual } from "node:crypto";

import {
  centavosDoPagamento,
  PRECOS_VENDA_CENTAVOS,
  precoDoCurso,
} from "./precos-venda";
import {
  matriculaHasFinanceiro,
  type MatriculaAluno,
  type MatriculaBody,
} from "./oraculo-matricula";

const ESTADOS: Record<string, string> = {
  AC: "Acre",
  AL: "Alagoas",
  AP: "Amapá",
  AM: "Amazonas",
  BA: "Bahia",
  CE: "Ceará",
  DF: "Distrito Federal",
  ES: "Espírito Santo",
  GO: "Goiás",
  MA: "Maranhão",
  MT: "Mato Grosso",
  MS: "Mato Grosso do Sul",
  MG: "Minas Gerais",
  PA: "Pará",
  PB: "Paraíba",
  PR: "Paraná",
  PE: "Pernambuco",
  PI: "Piauí",
  RJ: "Rio de Janeiro",
  RN: "Rio Grande do Norte",
  RS: "Rio Grande do Sul",
  RO: "Rondônia",
  RR: "Roraima",
  SC: "Santa Catarina",
  SP: "São Paulo",
  SE: "Sergipe",
  TO: "Tocantins",
};

export interface PreferenciaCheckout {
  items: Array<{
    title: string;
    quantity: 1;
    currency_id: "BRL";
    unit_price: number;
  }>;
  external_reference: string;
  notification_url: string;
  back_urls: { success: string; pending: string; failure: string };
  auto_return: "approved";
}

export interface PagamentoMercadoPago {
  id: string;
  status: string;
  transaction_amount: number;
  currency_id: string;
  external_reference: string | null;
}

export type DecisaoPagamento =
  | { acao: "ignorar"; motivo: "nao_aprovado" }
  | { acao: "rejeitar"; motivo: "valor" | "moeda" | "sem_referencia" | "sem_preco" }
  | { acao: "aprovar"; orderId: string; centavos: number };

export function assinaturaValida(input: {
  header: string;
  requestId: string;
  dataId: string;
  segredo: string;
}): boolean {
  const segredo = input.segredo.trim();
  const requestId = input.requestId.trim();
  const dataId = input.dataId.trim().toLowerCase();
  if (!segredo || !requestId || !dataId) return false;
  const partes = new Map<string, string>();
  for (const trecho of input.header.split(",")) {
    const [chave, valor] = trecho.trim().split("=", 2);
    if (chave && valor) partes.set(chave, valor);
  }
  const ts = partes.get("ts") ?? "";
  const v1 = partes.get("v1") ?? "";
  if (!/^\d+$/.test(ts) || !/^[a-f0-9]+$/i.test(v1)) return false;
  const manifesto = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const esperado = createHmac("sha256", segredo).update(manifesto).digest("hex");
  const a = Buffer.from(esperado, "utf8");
  const b = Buffer.from(v1.toLowerCase(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Preferência de um recebedor. Sem taxa de marketplace e sem divisão. */
export function montarPreferencia(input: {
  titulo: string;
  centavos: number;
  orderId: string;
  notificationUrl: string;
  retornoUrl: string;
}): PreferenciaCheckout {
  if (!Object.values(PRECOS_VENDA_CENTAVOS).includes(input.centavos)) {
    throw new Error("Preço a confirmar.");
  }
  if (!input.notificationUrl.startsWith("https://") || !input.retornoUrl.startsWith("https://")) {
    throw new Error("URL de pagamento incompleta.");
  }
  return {
    items: [
      {
        title: input.titulo.slice(0, 120),
        quantity: 1,
        currency_id: "BRL",
        unit_price: input.centavos / 100,
      },
    ],
    external_reference: input.orderId,
    notification_url: input.notificationUrl,
    back_urls: {
      success: input.retornoUrl,
      pending: input.retornoUrl,
      failure: input.retornoUrl,
    },
    auto_return: "approved",
  };
}

export async function criarPreferenciaRemota(
  fetchImpl: typeof fetch,
  token: string,
  preferencia: PreferenciaCheckout,
): Promise<string> {
  if (!token.trim()) throw new Error("Segredo ausente.");
  const response = await fetchImpl("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(preferencia),
  });
  if (!response.ok) throw new Error("Preferência recusada.");
  const body = (await response.json()) as { init_point?: unknown };
  if (typeof body.init_point !== "string" || !body.init_point.startsWith("https://")) {
    throw new Error("Preferência sem URL.");
  }
  return body.init_point;
}

export async function buscarPagamentoRemoto(
  fetchImpl: typeof fetch,
  token: string,
  paymentId: string,
): Promise<PagamentoMercadoPago> {
  if (!token.trim()) throw new Error("Segredo ausente.");
  if (!/^\d+$/.test(paymentId)) throw new Error("Pagamento inválido.");
  const response = await fetchImpl(
    `https://api.mercadopago.com/v1/payments/${paymentId}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok) throw new Error("Consulta do pagamento recusada.");
  const body = (await response.json()) as Record<string, unknown>;
  return {
    id: String(body["id"] ?? ""),
    status: typeof body["status"] === "string" ? body["status"] : "",
    transaction_amount: typeof body["transaction_amount"] === "number" ? body["transaction_amount"] : NaN,
    currency_id: typeof body["currency_id"] === "string" ? body["currency_id"] : "",
    external_reference:
      typeof body["external_reference"] === "string" ? body["external_reference"] : null,
  };
}

export function decidirPagamento(input: {
  idcurso: string;
  pagamento: PagamentoMercadoPago;
}): DecisaoPagamento {
  const preco = precoDoCurso(input.idcurso);
  if (preco == null) return { acao: "rejeitar", motivo: "sem_preco" };
  const referencia = input.pagamento.external_reference?.trim() ?? "";
  if (!referencia) return { acao: "rejeitar", motivo: "sem_referencia" };
  if (input.pagamento.status !== "approved") return { acao: "ignorar", motivo: "nao_aprovado" };
  if (input.pagamento.currency_id !== "BRL") return { acao: "rejeitar", motivo: "moeda" };
  const centavos = centavosDoPagamento(input.pagamento.transaction_amount);
  if (centavos !== preco) return { acao: "rejeitar", motivo: "valor" };
  return { acao: "aprovar", orderId: referencia, centavos };
}

export function estadoPorExtenso(value: string): string {
  const trimmed = value.trim();
  if (/^[A-Za-z]{2}$/.test(trimmed)) {
    const name = ESTADOS[trimmed.toUpperCase()];
    if (!name) throw new Error("Estado inválido.");
    return name;
  }
  if (trimmed.length < 4) throw new Error("Estado inválido.");
  return trimmed;
}

export function montarCorpoMatricula(input: {
  idoferta: string;
  idcurso: string;
  idcfc: string;
  idturma: string;
  idatendente: string;
  documento: string;
  nome: string;
  email: string;
  celular: string;
  dataNasc: string;
  rg: string;
  cnh: string;
  categoria: string;
  renach: string;
  cep: string;
  endereco: string;
  numero: string;
  bairro: string;
  cidade: string;
  estado: string;
}): MatriculaBody {
  const aluno: MatriculaAluno = {
    idoferta: input.idoferta,
    idcurso: input.idcurso,
    idcfc: input.idcfc,
    idturma: input.idturma,
    idatendente: input.idatendente,
    documentoaluno: input.documento.replace(/\D/g, ""),
    nome: input.nome.trim(),
    email: input.email.trim().toLowerCase(),
    celular: input.celular.replace(/\D/g, ""),
    data_nasc: input.dataNasc,
    rg: input.rg.trim(),
    cnh: input.cnh.replace(/\D/g, ""),
    categoria: input.categoria.trim().toUpperCase(),
    renach: input.renach.trim(),
    cep: input.cep.replace(/\D/g, ""),
    endereco: input.endereco.trim(),
    numero: input.numero.trim(),
    bairro: input.bairro.trim(),
    cidade: input.cidade.trim(),
    estado: estadoPorExtenso(input.estado),
    pais: "Brasil",
    externo: 1,
  };
  const body: MatriculaBody = { matriculas: aluno };
  if (matriculaHasFinanceiro(body) || "valor_contrato" in aluno) {
    throw new Error("A matrícula não pode levar bloco financeiro.");
  }
  return body;
}

export interface PedidoMemoria {
  id: string;
  idcurso: string;
  paymentStatus: "pending" | "paid";
  enrollmentStatus: "not_requested" | "processing" | "confirmed" | "failed";
  pagamentoId: string | null;
}

export interface RepositorioPedidos {
  lerPedido(orderId: string): Promise<PedidoMemoria | null>;
  lerEvento(paymentId: string): Promise<boolean>;
  marcarPago(orderId: string, paymentId: string, centavos: number): Promise<"ok" | "duplicado">;
  reivindicarMatricula(orderId: string): Promise<"chamar" | "ja_feita" | "em_andamento">;
  gravarMatricula(orderId: string, http: number, token: string): Promise<void>;
  gravarFalhaMatricula(orderId: string): Promise<void>;
}

export async function aplicarPagamentoAprovado(input: {
  repo: RepositorioPedidos;
  pagamento: PagamentoMercadoPago;
  idcurso: string;
  enviar: (body: MatriculaBody) => Promise<{ status: number; token: string }>;
  corpo: MatriculaBody;
}): Promise<{ resultado: "duplicado" | "nao_aprovado" | "rejeitado" | "pago" | "matricula_falhou" | "ja_paga" }> {
  const decisao = decidirPagamento({ idcurso: input.idcurso, pagamento: input.pagamento });
  if (decisao.acao === "ignorar") return { resultado: "nao_aprovado" };
  if (decisao.acao === "rejeitar") return { resultado: "rejeitado" };
  if (decisao.orderId !== input.pagamento.external_reference) return { resultado: "rejeitado" };

  const jaEvento = await input.repo.lerEvento(input.pagamento.id);
  const pedido = await input.repo.lerPedido(decisao.orderId);
  if (!pedido || pedido.idcurso !== input.idcurso) return { resultado: "rejeitado" };

  if (jaEvento && pedido.enrollmentStatus === "confirmed") return { resultado: "duplicado" };
  if (!jaEvento) {
    const marcado = await input.repo.marcarPago(decisao.orderId, input.pagamento.id, decisao.centavos);
    if (marcado === "duplicado" && pedido.enrollmentStatus === "confirmed") return { resultado: "duplicado" };
  } else if (pedido.enrollmentStatus === "processing") {
    return { resultado: "ja_paga" };
  }

  const reivindicacao = await input.repo.reivindicarMatricula(decisao.orderId);
  if (reivindicacao === "ja_feita") return { resultado: "duplicado" };
  if (reivindicacao === "em_andamento") return { resultado: "duplicado" };

  try {
    const resposta = await input.enviar(input.corpo);
    if (resposta.status === 201 && resposta.token) {
      await input.repo.gravarMatricula(decisao.orderId, resposta.status, resposta.token);
      return { resultado: "pago" };
    }
    await input.repo.gravarFalhaMatricula(decisao.orderId);
    return { resultado: "matricula_falhou" };
  } catch {
    await input.repo.gravarFalhaMatricula(decisao.orderId);
    return { resultado: "matricula_falhou" };
  }
}
