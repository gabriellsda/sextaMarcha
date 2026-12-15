"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PRECOS_VENDA_CENTAVOS = void 0;
exports.precoDoCurso = precoDoCurso;
exports.centavosDoPagamento = centavosDoPagamento;
/** Preço de venda ao cliente, em centavos. Fonte do servidor. Um recebedor, sem split. */
exports.PRECOS_VENDA_CENTAVOS = {
    "118": 12000,
    "125": 29000,
    "126": 20900,
    "135": 17900,
};
function precoDoCurso(idcurso) {
    const valor = exports.PRECOS_VENDA_CENTAVOS[idcurso];
    return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}
function centavosDoPagamento(valor) {
    if (!Number.isFinite(valor) || valor <= 0)
        return null;
    const centavos = Math.round(valor * 100);
    return Number.isSafeInteger(centavos) ? centavos : null;
}
