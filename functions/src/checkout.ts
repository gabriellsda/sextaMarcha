import { onCall, HttpsError } from "firebase-functions/v2/https";
import { getFirestore } from "firebase-admin/firestore";
import { createHash } from "node:crypto";

const db = getFirestore();
const options = {
  region: "southamerica-east1" as const,
  enforceAppCheck: true,
  maxInstances: 10,
};

const hashToken = (token: unknown) => {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
    throw new HttpsError("invalid-argument", "Link inválido.");
  return createHash("sha256").update(token).digest("hex");
};

export async function resolverPedidoDoToken(token: unknown) {
  const ref = db.collection("checkoutTokens").doc(hashToken(token));
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.["expiresAt"]?.toMillis?.() < Date.now())
    throw new HttpsError("not-found", "Link expirado ou indisponível.");
  const orderId = snap.data()?.["orderId"];
  if (typeof orderId !== "string")
    throw new HttpsError("not-found", "Pedido indisponível.");
  return orderId;
}

/** Leitura do pedido. Não marca pagamento. */
export const getPublicCheckout = onCall(options, async (request) => {
  const orderId = await resolverPedidoDoToken(request.data?.token);
  const [orderSnap, studentSnap] = await Promise.all([
    db.collection("orders").doc(orderId).get(),
    db.collection("students").doc(orderId).get(),
  ]);
  const order = orderSnap.data(),
    student = studentSnap.data();
  if (!order || !student || order["environment"] !== "sandbox")
    throw new HttpsError("not-found", "Pedido indisponível.");
  return {
    courseTitle: order["courseTitle"],
    amountCents: order["amountCents"],
    state: order["offerState"],
    environment: "sandbox",
    paymentStatus: order["paymentStatus"],
    enrollmentStatus: order["enrollmentStatus"] ?? "not_requested",
    acesso:
      order["paymentStatus"] === "paid" && typeof order["acessoToken"] === "string"
        ? order["acessoToken"]
        : "",
    studentName: student["fullName"],
    studentEmail: student["email"],
    studentPhoneLast4: String(student["phone"] ?? "").slice(-4),
  };
});

/**
 * confirmSandboxCheckout saiu dos exports.
 * Apagar a function já publicada exige um deploy explícito de remoção.
 * Esse deploy não faz parte desta mudança.
 */
