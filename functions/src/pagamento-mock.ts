/** Mesmos preços da tela. A matrícula só segue se o mock usar um deles. */
const PRECOS_CONFIRMADOS_CENTAVOS = [12000, 17900, 20900, 29000] as const;

export function pagamentoMockAceito(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const pagamento = value as {
    valorCentavos?: unknown;
    moeda?: unknown;
    confirmado?: unknown;
  };
  return (
    pagamento.confirmado === true &&
    pagamento.moeda === "BRL" &&
    typeof pagamento.valorCentavos === "number" &&
    Number.isSafeInteger(pagamento.valorCentavos) &&
    (PRECOS_CONFIRMADOS_CENTAVOS as readonly number[]).includes(pagamento.valorCentavos)
  );
}
