"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.pagamentoMockAceito = pagamentoMockAceito;
/** Mesmos preços da tela. A matrícula só segue se o mock usar um deles. */
const PRECOS_CONFIRMADOS_CENTAVOS = [12000, 17900, 20900, 29000];
function pagamentoMockAceito(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
    const pagamento = value;
    return (pagamento.confirmado === true &&
        pagamento.moeda === "BRL" &&
        typeof pagamento.valorCentavos === "number" &&
        Number.isSafeInteger(pagamento.valorCentavos) &&
        PRECOS_CONFIRMADOS_CENTAVOS.includes(pagamento.valorCentavos));
}
