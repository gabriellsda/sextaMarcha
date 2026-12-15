/** Firebase Web SDK public identifiers (not service-account secrets). Replace with Firebase Console values. */

export const environment = {
  production: false,
  /** No localhost o pagar simula. Fora do localhost o botão abre o Mercado Pago. */
  pagamentoSimulado: true,

  firebase: {
    apiKey: "AIzaSyBYVTq-iC1Kfk-QEFWSOz9qBiiJFxSC7gU",
    authDomain: "sexta-marcha-app.firebaseapp.com",
    projectId: "sexta-marcha-app",
    storageBucket: "sexta-marcha-app.firebasestorage.app",
    messagingSenderId: "333663448803",
    appId: "1:333663448803:web:4a3489ed39929c375e5fd6",
  },

  appCheckSiteKey: "6LezrxEuAAAAAEH_4heFD37LGwhcj3SbcMr5shkS",
  contactEmail: "",
  contactWhatsApp: "",
};
