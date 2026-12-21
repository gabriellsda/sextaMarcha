"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.COURSE_OFFERS = void 0;
exports.getActiveOffer = getActiveOffer;
exports.publicOffer = publicOffer;
exports.COURSE_OFFERS = [
    {
        id: "118sc-icetran",
        courseId: "reciclagem",
        title: "Curso de Reciclagem para Condutores Infratores | Santa Catarina",
        referenceCode: "118sc-icetran",
        state: "SC",
        priceCents: 12000,
        currency: "BRL",
        environment: "sandbox",
        status: "active",
        integration: {
            idoferta: "198",
            idcurso: "118",
            idcfc: "1647",
            idturma: "676",
            idatendente: "2",
        },
    },
    {
        id: "118",
        courseId: "reciclagem",
        title: "Reciclagem para Condutores Infratores (RCI)",
        referenceCode: "118",
        state: "SC",
        priceCents: 12000,
        currency: "BRL",
        environment: "sandbox",
        status: "active",
        integration: { idoferta: "204", idcurso: "118", idcfc: "4201", idturma: "682", idatendente: "7" },
    },
    {
        id: "135",
        courseId: "preventiva",
        title: "Preventivo de Reciclagem",
        referenceCode: "135",
        state: "SC",
        priceCents: 17900,
        currency: "BRL",
        environment: "sandbox",
        status: "active",
        integration: { idoferta: "204", idcurso: "135", idcfc: "4201", idturma: "682", idatendente: "7" },
    },
    {
        id: "125",
        courseId: "emergencia",
        title: "Condutores de Veículos de Emergência",
        referenceCode: "125",
        state: "SC",
        priceCents: 29000,
        currency: "BRL",
        environment: "sandbox",
        status: "active",
        integration: { idoferta: "180", idcurso: "125", idcfc: "4201", idturma: "652", idatendente: "7" },
    },
    {
        id: "126",
        courseId: "emergencia",
        title: "Atualização — Veículos de Emergência",
        referenceCode: "126",
        state: "SC",
        priceCents: 20900,
        currency: "BRL",
        environment: "sandbox",
        status: "active",
        integration: { idoferta: "180", idcurso: "126", idcfc: "4201", idturma: "652", idatendente: "7" },
    },
    ...[{ "id": "mopp", "title": "MOPP — Produtos Perigosos" }, { "id": "coletivo", "title": "Transporte Coletivo de Passageiros" }, { "id": "escolar", "title": "Transporte Escolar" }, { "id": "emergencia", "title": "Transporte de Emergência" }, { "id": "indivisivel", "title": "Transporte de Cargas Indivisíveis" }, { "id": "mototaxi", "title": "Formação de Mototaxista" }, { "id": "motofrete", "title": "Formação de Motofretista" }, { "id": "reciclagem", "title": "Reciclagem para Condutores Infratores" }, { "id": "preventiva", "title": "Reciclagem Preventiva" }, { "id": "atualizacao", "title": "Atualização de Cursos Especializados" }, { "id": "taxista", "title": "Formação de Taxista" }, { "id": "antt", "title": "TAC e Responsável Técnico — ANTT" }].map((c) => ({ id: `demo-${c.id}`, courseId: c.id, title: c.title, referenceCode: `demo-${c.id}`, state: null, priceCents: 0, currency: "BRL", environment: "sandbox", status: "active", integration: { idoferta: "", idcurso: "", idcfc: "", idturma: "", idatendente: "" } })),
];
function getActiveOffer(offerId) {
    return exports.COURSE_OFFERS.find((offer) => offer.id === offerId && offer.status === "active");
}
function publicOffer(offer) {
    return {
        id: offer.id,
        courseId: offer.courseId,
        title: offer.title,
        state: offer.state,
        priceCents: offer.priceCents,
        currency: offer.currency,
        environment: offer.environment,
        status: offer.status,
    };
}
