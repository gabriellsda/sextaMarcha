/** Preço de venda ao cliente, em centavos. Fonte do servidor. Um recebedor, sem split. */
export const PRECOS_VENDA_CENTAVOS: Readonly<Record<string, number>> = {
  "118": 12000,
  "125": 29000,
  "126": 20900,
  "135": 17900,
};

export function precoDoCurso(idcurso: string): number | null {
  const valor = PRECOS_VENDA_CENTAVOS[idcurso];
  return Number.isSafeInteger(valor) && valor > 0 ? valor : null;
}

export function centavosDoPagamento(valor: number): number | null {
  if (!Number.isFinite(valor) || valor <= 0) return null;
  const centavos = Math.round(valor * 100);
  return Number.isSafeInteger(centavos) ? centavos : null;
}
