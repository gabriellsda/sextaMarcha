"use strict";
/**
 * Cliente server-to-server de POST /api/set/matricula.
 * A credencial entra por variável de ambiente e não fica no código.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MATRICULA_URL = void 0;
exports.credencialDoAmbiente = credencialDoAmbiente;
exports.validarLocal = validarLocal;
exports.matriculaHasFinanceiro = matriculaHasFinanceiro;
exports.acessoDiretoUrl = acessoDiretoUrl;
exports.enviarMatricula = enviarMatricula;
exports.MATRICULA_URL = "https://icetran.alfamaoraculo.com.br/api/set/matricula";
const OBRIGATORIOS = [
    "idoferta",
    "idcurso",
    "idcfc",
    "idturma",
    "idatendente",
    "documentoaluno",
    "nome",
    "email",
    "celular",
    "data_nasc",
    "cep",
    "endereco",
    "numero",
    "bairro",
    "cidade",
    "estado",
    "pais",
    "externo",
];
function credencialDoAmbiente(env = process.env) {
    const email = env.ORACULO_EMAIL?.trim() ?? "";
    const senha = env.ORACULO_SENHA?.trim() ?? "";
    if (!email || !senha)
        return null;
    return { email, senha };
}
function validarLocal(url, credencial, body) {
    const missing = [];
    if (url !== exports.MATRICULA_URL)
        missing.push("url");
    if (!credencial?.email)
        missing.push("email");
    if (!credencial?.senha)
        missing.push("senha");
    const aluno = body?.matriculas;
    if (!aluno || typeof aluno !== "object" || Array.isArray(aluno)) {
        missing.push("matriculas");
        return missing;
    }
    for (const field of OBRIGATORIOS) {
        const value = aluno[field];
        if (value === undefined || value === null || value === "") {
            missing.push(field);
        }
    }
    if (aluno.externo !== 1)
        missing.push("externo");
    if (!aluno.numero || aluno.numero === "0")
        missing.push("numero");
    if (/^[A-Za-z]{2}$/.test(aluno.estado ?? ""))
        missing.push("estado");
    if (aluno.pais !== "Brasil")
        missing.push("pais");
    if (matriculaHasFinanceiro(body))
        missing.push("financeiro");
    if (Object.prototype.hasOwnProperty.call(aluno, "valor_contrato")) {
        missing.push("valor_contrato");
    }
    return missing;
}
function matriculaHasFinanceiro(value) {
    return JSON.stringify(value).toLowerCase().includes("financeiro");
}
function acessoDiretoUrl(token) {
    const url = new URL("https://icetran.alfamaoraculo.com.br/api/get/aluno/logarAluno");
    url.searchParams.set("token", token);
    return url.toString();
}
async function enviarMatricula(body, credencial) {
    const missing = validarLocal(exports.MATRICULA_URL, credencial, body);
    if (missing.length) {
        throw new Error(`Matrícula incompleta: ${missing.join(", ")}`);
    }
    const response = await fetch(exports.MATRICULA_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            EMAIL: credencial.email,
            SENHA: credencial.senha,
        },
        body: JSON.stringify(body),
    });
    const raw = await response.text();
    let parsed = null;
    try {
        parsed = raw ? JSON.parse(raw) : null;
    }
    catch {
        parsed = null;
    }
    return { status: response.status, body: parsed };
}
