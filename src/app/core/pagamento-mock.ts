/** Preços de venda confirmados, em centavos. O mock não cobra e não vai ao Firebase. */
export const PRECOS_CONFIRMADOS_CENTAVOS = [12000, 17900, 20900, 29000] as const;

export interface PagamentoMock {
  valorCentavos: number;
  moeda: "BRL";
  confirmado: true;
}

export function precoConfirmado(valorCentavos: number): boolean {
  return (
    Number.isSafeInteger(valorCentavos) &&
    (PRECOS_CONFIRMADOS_CENTAVOS as readonly number[]).includes(valorCentavos)
  );
}

/** Confirma só na memória, pelo preço do curso. Não chama gateway. */
export function confirmarPagamentoMock(valorCentavos: number): PagamentoMock {
  if (!precoConfirmado(valorCentavos)) {
    throw new Error("Preço a confirmar.");
  }
  return {
    valorCentavos,
    moeda: "BRL",
    confirmado: true,
  };
}
