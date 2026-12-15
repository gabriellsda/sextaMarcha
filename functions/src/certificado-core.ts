const CERTIFICADO_URL =
  "https://icetran.alfamaoraculo.com.br/api/get/aluno/emitirCertificado";

export interface ItemCertificado {
  matricula: string;
  curso: string;
  idfolha: string;
}

export interface CachePdf {
  ler(caminho: string): Promise<Buffer | null>;
  gravar(caminho: string, bytes: Buffer): Promise<void>;
}

function idfolhaDaUrl(url: string): string {
  try {
    return new URL(url).searchParams.get("idfolha") ?? "";
  } catch {
    return "";
  }
}

export function caminhoCache(orderId: string, idmatricula: string, idfolha: string): string {
  return `certificados/${orderId}/${idmatricula}-${idfolha}.pdf`;
}

export async function listarCertificados(input: {
  fetchImpl: typeof fetch;
  email: string;
  senha: string;
  cpf: string;
}): Promise<{ http: number; itens: ItemCertificado[] }> {
  const url = new URL(CERTIFICADO_URL);
  url.searchParams.set("cpf", input.cpf);
  const response = await input.fetchImpl(url, {
    headers: { EMAIL: input.email, SENHA: input.senha },
  });
  if (response.status === 403 || response.status === 404) {
    return { http: response.status, itens: [] };
  }
  if (!response.ok) return { http: response.status, itens: [] };
  const body = (await response.json().catch(() => null)) as unknown;
  const lista = Array.isArray(body) ? body : [];
  const itens: ItemCertificado[] = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const row = item as { matricula?: unknown; curso?: unknown; download_url?: unknown };
    const matricula = typeof row.matricula === "string" ? row.matricula : "";
    const curso = typeof row.curso === "string" ? row.curso : "";
    const idfolha =
      typeof row.download_url === "string" ? idfolhaDaUrl(row.download_url) : "";
    if (matricula && matricula !== input.cpf) itens.push({ matricula, curso, idfolha });
  }
  return { http: response.status, itens };
}

export async function baixarCertificado(input: {
  fetchImpl: typeof fetch;
  cache: CachePdf;
  email: string;
  senha: string;
  cpf: string;
  orderId: string;
  idmatricula: string;
  idfolha: string;
}): Promise<{ http: number; pdf?: Buffer; cache: boolean }> {
  if (!input.idmatricula || !input.idfolha || input.idmatricula === input.cpf) {
    return { http: 400, cache: false };
  }
  const caminho = caminhoCache(input.orderId, input.idmatricula, input.idfolha);
  const guardado = await input.cache.ler(caminho);
  if (guardado) return { http: 200, pdf: guardado, cache: true };
  const url = new URL(CERTIFICADO_URL);
  url.searchParams.set("action", "download");
  url.searchParams.set("cpf", input.cpf);
  url.searchParams.set("idmatricula", input.idmatricula);
  url.searchParams.set("idfolha", input.idfolha);
  const response = await input.fetchImpl(url, {
    headers: { EMAIL: input.email, SENHA: input.senha },
  });
  if (response.status === 403 || response.status === 404) {
    return { http: response.status, cache: false };
  }
  if (!response.ok) return { http: response.status, cache: false };
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.subarray(0, 4).equals(Buffer.from("%PDF"))) {
    return { http: 502, cache: false };
  }
  await input.cache.gravar(caminho, bytes);
  return { http: 200, pdf: bytes, cache: false };
}
