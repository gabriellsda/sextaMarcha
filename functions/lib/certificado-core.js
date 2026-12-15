"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.caminhoCache = caminhoCache;
exports.listarCertificados = listarCertificados;
exports.baixarCertificado = baixarCertificado;
const CERTIFICADO_URL = "https://icetran.alfamaoraculo.com.br/api/get/aluno/emitirCertificado";
function idfolhaDaUrl(url) {
    try {
        return new URL(url).searchParams.get("idfolha") ?? "";
    }
    catch {
        return "";
    }
}
function caminhoCache(orderId, idmatricula, idfolha) {
    return `certificados/${orderId}/${idmatricula}-${idfolha}.pdf`;
}
async function listarCertificados(input) {
    const url = new URL(CERTIFICADO_URL);
    url.searchParams.set("cpf", input.cpf);
    const response = await input.fetchImpl(url, {
        headers: { EMAIL: input.email, SENHA: input.senha },
    });
    if (response.status === 403 || response.status === 404) {
        return { http: response.status, itens: [] };
    }
    if (!response.ok)
        return { http: response.status, itens: [] };
    const body = (await response.json().catch(() => null));
    const lista = Array.isArray(body) ? body : [];
    const itens = [];
    for (const item of lista) {
        if (!item || typeof item !== "object")
            continue;
        const row = item;
        const matricula = typeof row.matricula === "string" ? row.matricula : "";
        const curso = typeof row.curso === "string" ? row.curso : "";
        const idfolha = typeof row.download_url === "string" ? idfolhaDaUrl(row.download_url) : "";
        if (matricula && matricula !== input.cpf)
            itens.push({ matricula, curso, idfolha });
    }
    return { http: response.status, itens };
}
async function baixarCertificado(input) {
    if (!input.idmatricula || !input.idfolha || input.idmatricula === input.cpf) {
        return { http: 400, cache: false };
    }
    const caminho = caminhoCache(input.orderId, input.idmatricula, input.idfolha);
    const guardado = await input.cache.ler(caminho);
    if (guardado)
        return { http: 200, pdf: guardado, cache: true };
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
    if (!response.ok)
        return { http: response.status, cache: false };
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.subarray(0, 4).equals(Buffer.from("%PDF"))) {
        return { http: 502, cache: false };
    }
    await input.cache.gravar(caminho, bytes);
    return { http: 200, pdf: bytes, cache: false };
}
