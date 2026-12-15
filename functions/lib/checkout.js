"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPublicCheckout = void 0;
exports.resolverPedidoDoToken = resolverPedidoDoToken;
const https_1 = require("firebase-functions/v2/https");
const firestore_1 = require("firebase-admin/firestore");
const node_crypto_1 = require("node:crypto");
const db = (0, firestore_1.getFirestore)();
const options = {
    region: "southamerica-east1",
    enforceAppCheck: true,
    maxInstances: 10,
};
const hashToken = (token) => {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token))
        throw new https_1.HttpsError("invalid-argument", "Link inválido.");
    return (0, node_crypto_1.createHash)("sha256").update(token).digest("hex");
};
async function resolverPedidoDoToken(token) {
    const ref = db.collection("checkoutTokens").doc(hashToken(token));
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.["expiresAt"]?.toMillis?.() < Date.now())
        throw new https_1.HttpsError("not-found", "Link expirado ou indisponível.");
    const orderId = snap.data()?.["orderId"];
    if (typeof orderId !== "string")
        throw new https_1.HttpsError("not-found", "Pedido indisponível.");
    return orderId;
}
/** Leitura do pedido. Não marca pagamento. */
exports.getPublicCheckout = (0, https_1.onCall)(options, async (request) => {
    const orderId = await resolverPedidoDoToken(request.data?.token);
    const [orderSnap, studentSnap] = await Promise.all([
        db.collection("orders").doc(orderId).get(),
        db.collection("students").doc(orderId).get(),
    ]);
    const order = orderSnap.data(), student = studentSnap.data();
    if (!order || !student || order["environment"] !== "sandbox")
        throw new https_1.HttpsError("not-found", "Pedido indisponível.");
    return {
        courseTitle: order["courseTitle"],
        amountCents: order["amountCents"],
        state: order["offerState"],
        environment: "sandbox",
        paymentStatus: order["paymentStatus"],
        enrollmentStatus: order["enrollmentStatus"] ?? "not_requested",
        acesso: order["paymentStatus"] === "paid" && typeof order["acessoToken"] === "string"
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
