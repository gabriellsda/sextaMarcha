import { Component, inject, signal } from "@angular/core";
import { CurrencyPipe, DecimalPipe } from "@angular/common";
import { RouterLink } from "@angular/router";
import { CommercialService, PartnerProfile } from "../core/commercial.service";
import { courses } from "../data/courses";
import {
  DashboardLayoutComponent,
  DashboardSection,
} from "../layouts/dashboard/dashboard-layout.component";
import {
  CourseOrderSummary,
  CourseOrdersService,
} from "../core/course-orders.service";

import { httpsCallable } from "firebase/functions";
import { functions } from "../core/firebase";
interface AdminCourse {
  id: string;
  title: string;
  courseId: string;
  enabled: boolean;
  amountCents: number;
  icetranCostCents: number;
  commissionCents: number;
  state: string;
  officialCode: string;
  image: string;
  configured: boolean;
}
@Component({
  standalone: true,
  imports: [CurrencyPipe, DecimalPipe, RouterLink, DashboardLayoutComponent],
  templateUrl: "./master.component.html",
  styleUrl: "./master.component.css",
})
export class MasterComponent {
  readonly service = inject(CommercialService);

  readonly section = signal<DashboardSection>("overview");
  readonly filter = signal("");
  readonly status = signal("all");
  readonly busy = signal(false);
  readonly error = signal("");

  readonly catalog = courses;
  adminCatalog = signal<AdminCourse[]>([]);
  catalogDraft = signal<AdminCourse | null>(null);
  catalogLoading = signal(false);
  async loadCatalog() {
    this.catalogLoading.set(true);
    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");
      if (!functions) throw Error();
      const r = await httpsCallable<unknown, { items: AdminCourse[] }>(
        functions,
        "listAdminCatalog",
      )({});
      this.adminCatalog.set(r.data.items);
    } catch {
      this.adminCatalog.set([]);
      this.error.set("Falha ao carregar catálogo administrativo.");
    } finally {
      this.catalogLoading.set(false);
    }
  }
  centsFromInput(v: string) {
    return Math.round(Number(v) * 100);
  }
  editCatalog(c: AdminCourse) {
    this.catalogDraft.set({
      ...c,
      image: c.image || courses.find((x) => x.id === c.courseId)?.image || "",
    });
  }
  patchCatalog(p: Partial<AdminCourse>) {
    const d = this.catalogDraft();
    if (d) this.catalogDraft.set({ ...d, ...p });
  }
  async saveCatalog() {
    const d = this.catalogDraft();
    if (!d || this.busy()) return;
    this.busy.set(true);
    this.error.set("");
    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");
      if (!functions) throw Error();
      await httpsCallable(functions, "saveAdminCatalog")(d);
      this.catalogDraft.set(null);
      await this.loadCatalog();
      this.notice.set("Configuração comercial salva.");
    } catch (e) {
      this.error.set(
        e instanceof Error ? e.message : "Falha ao salvar catálogo.",
      );
    } finally {
      this.busy.set(false);
    }
  }
  get availableCatalog() {
    return this.adminCatalog().filter((c) => c.enabled && c.amountCents > 0);
  }
  chooseOffer(id: string) {
    this.offerCourse.set(id);
    const c = this.availableCatalog.find((x) => x.id === id);
    this.offerPrice.set(String((c?.amountCents ?? 0) / 100));
    this.offerCost.set(String((c?.icetranCostCents ?? 0) / 100));
    this.offerCommission.set(String((c?.commissionCents ?? 0) / 100));
  }

  readonly courseOrders = inject(CourseOrdersService);

  readonly paymentBusy = signal<string | null>(null);
  readonly paymentNotice = signal("");

  async confirmTestPayment(orderId: string) {
    if (this.paymentBusy()) return;

    const confirmed = confirm(
      "Confirmar pagamento FICTÍCIO deste pedido? " +
        "Serão criados registros simulados de venda, " +
        "comissão e matrícula. Nenhum dinheiro será movimentado.",
    );

    if (!confirmed) return;

    this.paymentBusy.set(orderId);
    this.paymentNotice.set("");
    this.error.set("");

    try {
      this.paymentNotice.set("O pagamento é confirmado só pelo Mercado Pago, na página do pedido.");
    } catch (e) {
      console.error(e);
      this.error.set("Não foi possível confirmar o pagamento simulado.");
    } finally {
      this.paymentBusy.set(null);
    }
  }

  async refreshCourseOrders() {
    try {
      await this.courseOrders.refresh();
    } catch {
      this.error.set("Não foi possível carregar os pedidos.");
    }
  }

  selectSection(section: DashboardSection) {
    this.section.set(section);
    if (section === "courses" || section === "partners")
      void this.loadCatalog();

    if (section === "sales" || section === "commissions") {
      void this.refreshCourseOrders();
    }
  }
  get partners() {
    return this.service
      .partners()
      .filter(
        (p) =>
          (this.status() === "all" || p.status === this.status()) &&
          `${p.name} ${p.business} ${p.email} ${p.cnpj} ${p.crdd}`
            .toLowerCase()
            .includes(this.filter().toLowerCase()),
      );
  }

  get partnerProfiles() {
    return this.service.partners().filter((p) => p.role !== "master");
  }

  get activeCount() {
    return this.partnerProfiles.filter((p) => p.status === "active").length;
  }

  get pendingCount() {
    return this.partnerProfiles.filter((p) => p.status === "pending").length;
  }

  get paid() {
    return this.service
      .sales()
      .filter(
        (sale) =>
          sale.status === "paid" &&
          sale.simulated !== true &&
          sale.environment !== "sandbox",
      );
  }

  get revenue() {
    return this.paid.reduce((total, s) => total + (Number(s.amount) || 0), 0);
  }

  get commission() {
    return this.paid.reduce(
      (total, s) => total + (Number(s.commissionAmount) || 0),
      0,
    );
  }

  count(uid: string) {
    return this.paid.filter((s) => s.partnerId === uid).length;
  }

  total(uid: string) {
    return this.paid
      .filter((s) => s.partnerId === uid)
      .reduce((total, s) => total + (Number(s.amount) || 0), 0);
  }

  courseName(id: string) {
    return courses.find((c) => c.id === id)?.title || id;
  }

  partnerName(uid: string) {
    return this.service.partners().find((p) => p.uid === uid)?.business || uid;
  }

  async reload() {
    this.busy.set(true);
    this.error.set("");

    try {
      await this.service.refresh();
    } catch {
      this.error.set("Falha ao atualizar os dados.");
    } finally {
      this.busy.set(false);
    }
  }

  async changeStatus(partner: PartnerProfile, status: "active" | "suspended") {
    if (!confirm(`Confirmar alteração de ${partner.business} para ${status}?`))
      return;

    this.busy.set(true);
    this.error.set("");

    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");

      if (!functions) {
        throw Error("Firebase não configurado");
      }

      await httpsCallable(
        functions,
        "setPartnerStatus",
      )({
        partnerId: partner.uid,
        status,
      });

      await this.service.refresh();
    } catch {
      this.error.set(
        "Não foi possível atualizar o parceiro. Confira as permissões e a Cloud Function.",
      );
    } finally {
      this.busy.set(false);
    }
  }

  async partnerAction(p: PartnerProfile, action: string) {
    if (this.busy()) return;
    let notes = "";
    let courseId = "";
    if (action === "createPartnerCourseRequest") {
      const value = prompt(
        "Informe o ID do curso:\n" +
          this.catalog.map((c) => c.id + " — " + c.title).join("\n"),
      );
      if (!value || !this.catalog.some((c) => c.id === value.trim())) return;
      courseId = value.trim();
    }
    if (action === "updatePartnerRelationship") {
      const value = prompt("Observações do contato", p.relationshipNotes || "");
      if (value === null) return;
      notes = value;
    }
    if (
      action === "releasePartnerPortal" &&
      !confirm("Liberar portal e enviar link de definição de senha?")
    )
      return;
    this.busy.set(true);
    this.error.set("");
    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");
      if (!functions) throw Error("Firebase não configurado");
      const result = await httpsCallable(
        functions,
        action,
      )({ partnerId: p.uid, notes, courseId });
      if (action === "sendWhatsAppTest")
        alert(
          "WhatsApp: " +
            String((result.data as { status?: string }).status || "unknown"),
        );
      if (action === "releasePartnerPortal")
        await this.service.resetPassword(p.email);
      await this.service.refresh();
    } catch {
      this.error.set(
        "Falha na ação. Atualize a lista e confira o status antes de repetir.",
      );
    } finally {
      this.busy.set(false);
    }
  }
  whatsappLink(p: PartnerProfile) {
    const digits = p.phone.replace(/\D/g, "");
    return (
      "https://wa.me/" +
      (digits.length <= 11 ? "55" : "") +
      digits +
      "?text=" +
      encodeURIComponent(
        "Olá, " +
          p.name +
          "! Aqui é da 6ª Marcha. Recebemos seu cadastro e vamos acompanhar sua ativação comercial.",
      )
    );
  }

  readonly messageTypes = [
    "Boas-vindas",
    "Orientação comercial",
    "Grupo de parceiros",
    "Integração em andamento",
    "Ativação comercial",
    "Catálogo de cursos",
  ];
  readonly messageType = signal("Boas-vindas");
  relationshipMessage(p: PartnerProfile) {
    const hello = `Olá, ${p.name.split(" ")[0]}! Tudo bem?`;
    switch (this.messageType()) {
      case "Catálogo de cursos":
        return this.catalogMessage(p);
      case "Orientação comercial":
        return `${hello} Após a ativação comercial, funciona de forma simples:\n1. Você solicita o curso pelo WhatsApp.\n2. Enviamos o material e o link de compra.\n3. Você encaminha ao cliente.\n4. O cliente compra e recebe o acesso após a matrícula.\n5. Você recebe a comissão pelas vendas elegíveis.\nNossa equipe acompanha todo o processo!`;
      case "Grupo de parceiros":
        return `${hello} Entre no grupo oficial de parceiros da 6ª Marcha para acompanhar novidades e materiais comerciais: https://chat.whatsapp.com/Gu5Pa1Sbd6wH3O8gRw0Czu`;
      case "Integração em andamento":
        return `${hello} Estamos finalizando a integração tecnológica. Em breve, você receberá diretamente pelo WhatsApp seus links exclusivos de indicação e as orientações para começar. Vamos acelerar juntos!`;
      case "Ativação comercial":
        return p.status === "active"
          ? `${hello} Seu cadastro foi aprovado! Você está habilitado para receber os materiais comerciais e, assim que concluirmos a integração, seus links exclusivos de indicação pelo WhatsApp.`
          : `${hello} Seu cadastro está em preparação para a ativação comercial. Avisaremos quando a operação estiver disponível.`;
      default:
        return `${hello}\n\nSeja bem-vindo à 6ª Marcha! Recebemos seu cadastro no Programa de Parceiros.\n\nVamos te ajudar a ampliar os serviços do seu estabelecimento através da comercialização de cursos de educação no trânsito.`;
    }
  }
  catalogMessage(p: PartnerProfile) {
    if (p.status !== "active")
      return "Seu cadastro está aguardando ativação comercial.";
    if (this.catalogLoading()) return "Carregando catálogo...";
    const items = this.availableCatalog;
    if (!items.length)
      return "Nenhum curso habilitado no catálogo de homologação.";
    return (
      `Olá, ${p.name.split(" ")[0]}! 🏁\n*Catálogo Sexta Marcha — HOMOLOGAÇÃO*\n\n` +
      items
        .map(
          (c, i) =>
            `${i + 1}. ${c.title}${c.state ? " (" + c.state + ")" : ""} — ${this.money(c.amountCents / 100)}`,
        )
        .join("\n") +
      "\n\nResponda com o número do curso desejado para receber seu link de teste. Sem cobrança ou matrícula real."
    );
  }
  async prepareCatalog(p: PartnerProfile) {
    if (p.status !== "active") {
      this.error.set("Ative o parceiro antes de enviar o catálogo.");
      return;
    }
    this.messageType.set("Catálogo de cursos");
    await this.loadCatalog();
  }
  get relationshipReady() {
    return (
      this.messageType() !== "Catálogo de cursos" ||
      (!this.catalogLoading() && this.availableCatalog.length > 0)
    );
  }
  async sendCommercial(p: PartnerProfile) {
    if (
      !functions ||
      this.busy() ||
      !p.whatsappConsent ||
      !this.relationshipReady
    )
      return;
    if (
      !confirm(
        "Enviar esta mensagem pelo WhatsApp oficial? O parceiro precisa ter iniciado conversa nas últimas 24 horas.",
      )
    )
      return;
    this.busy.set(true);
    this.error.set("");
    try {
      await httpsCallable(
        functions,
        "sendCommercialWhatsApp",
      )({ partnerId: p.uid, message: this.relationshipMessage(p) });
      this.notice.set(
        "Mensagem aceita pela Meta; entrega ainda não confirmada.",
      );
    } catch {
      this.error.set(
        "Envio não confirmado. Confira a janela de 24 horas e o WhatsApp antes de repetir.",
      );
    } finally {
      this.busy.set(false);
    }
  }
  async copyRelationship(p: PartnerProfile) {
    try {
      await navigator.clipboard.writeText(this.relationshipMessage(p));
      this.notice.set("Mensagem copiada.");
    } catch {
      this.error.set("Não foi possível copiar a mensagem.");
    }
  }
  selectedPartner = signal("");
  partnerTab = signal("overview");
  notice = signal("");
  offerDraft = signal<PartnerProfile | null>(null);
  offerCourse = signal("118sc-icetran");
  offerPrice = signal("200");
  offerCost = signal("84");
  offerCommission = signal("60");
  offerUrl = signal("");
  get selectedPaid() {
    return this.selectedOrders.filter(
      (o) => o.paymentStatus === "paid" && o.environment === "sandbox",
    );
  }
  get selectedCommission() {
    return this.selectedPaid.reduce((n, o) => n + o.commissionCents, 0) / 100;
  }
  get selected() {
    return this.partnerProfiles.find((p) => p.uid === this.selectedPartner());
  }
  openPartner(p: PartnerProfile) {
    this.selectedPartner.set(p.uid);
    this.partnerTab.set("overview");
    this.messageType.set("Boas-vindas");
    void this.refreshCourseOrders();
  }
  label(value: string | undefined) {
    return (
      (
        {
          active: "Ativo",
          pending: "Pendente",
          suspended: "Suspenso",
          new: "Novo",
          contacted: "Contatado",
          sent: "Enviado",
          processing: "Em processamento",
          simulated_confirmed: "Confirmada (teste)",
          paid: "Pago",
        } as Record<string, string>
      )[value || ""] ||
      value ||
      "—"
    );
  }
  money(value: number) {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }
  get selectedOrders() {
    return this.courseOrders
      .orders()
      .filter((o) => o.partnerId === this.selectedPartner());
  }
  messageLink(phone: string, message: string) {
    const digits = phone.replace(/\D/g, "");
    return (
      "https://wa.me/" +
      (digits.length <= 11 ? "55" : "") +
      digits +
      "?text=" +
      encodeURIComponent(message)
    );
  }
  partnerNotice(o: CourseOrderSummary) {
    const p = this.partnerProfiles.find((p) => p.uid === o.partnerId);
    return p?.whatsappConsent
      ? this.messageLink(
          p.phone,
          "HOMOLOGAÇÃO — 6ª Marcha\nVenda simulada confirmada\nAluno: " +
            o.studentName +
            "\nCurso: " +
            o.courseTitle +
            "\nValor: " +
            this.money(o.amountCents / 100) +
            "\nComissão: " +
            this.money(o.commissionCents / 100) +
            "\nMatrícula: " +
            this.label(o.enrollmentStatus) +
            "\nNenhum repasse real.",
        )
      : null;
  }
  async copyStudentNotice(o: CourseOrderSummary) {
    try {
      await navigator.clipboard.writeText(
        "HOMOLOGAÇÃO — Pagamento de teste confirmado para " +
          o.courseTitle +
          ". " +
          (o.enrollmentStatus === "simulated_confirmed"
            ? "Matrícula simulada confirmada."
            : "Matrícula em processamento.") +
          " Nenhuma matrícula ou acesso real foi liberado.",
      );
      this.notice.set("Mensagem do aluno copiada!");
    } catch {
      this.error.set("Não foi possível copiar a mensagem.");
    }
  }
  financeDay = signal(
    new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
      new Date(),
    ),
  );
  financeMonth = signal(this.financeDay().slice(0, 7));
  private day(o: CourseOrderSummary) {
    return o.paidAt
      ? new Intl.DateTimeFormat("sv-SE", {
          timeZone: "America/Sao_Paulo",
        }).format(new Date(o.paidAt))
      : "";
  }
  get sandboxPaid() {
    return this.courseOrders
      .orders()
      .filter((o) => o.environment === "sandbox" && o.paymentStatus === "paid");
  }
  get dailyRows() {
    return this.partnerProfiles
      .map((p) => ({
        name: p.business,
        orders: this.sandboxPaid.filter(
          (o) => o.partnerId === p.uid && this.day(o) === this.financeDay(),
        ),
      }))
      .filter((r) => r.orders.length)
      .map((r) => ({
        name: r.name,
        count: r.orders.length,
        total: r.orders.reduce((n, o) => n + o.commissionCents, 0) / 100,
      }));
  }
  get monthOrders() {
    return this.sandboxPaid.filter(
      (o) =>
        this.day(o).startsWith(this.financeMonth()) && !!this.financeMonth(),
    );
  }
  get monthCost() {
    return (
      this.monthOrders.reduce((n, o) => n + (o.icetranCostCents ?? 0), 0) / 100
    );
  }
  get monthGross() {
    return (
      this.monthOrders.reduce(
        (n, o) =>
          n + o.amountCents - o.commissionCents - (o.icetranCostCents ?? 0),
        0,
      ) / 100
    );
  }
  get missingCost() {
    return this.monthOrders.some((o) => o.icetranCostCents == null);
  }
  get missingDate() {
    return this.sandboxPaid.filter((o) => !o.paidAt).length;
  }
  offerPartner = signal("");
  offerMessage = signal("");
  offerMaterial = signal<{
    title: string;
    business: string;
    price: string;
    commission: string;
  } | null>(null);
  get offerMargin() {
    return (
      (Math.round(Number(this.offerPrice()) * 100) -
        Math.round(Number(this.offerCost()) * 100) -
        Math.round(Number(this.offerCommission()) * 100)) /
      100
    );
  }
  async copyPartnerTerms() {
    const m = this.offerMaterial();
    if (!m) return;
    try {
      await navigator.clipboard.writeText(
        "HOMOLOGAÇÃO — 6ª Marcha\n" +
          m.title +
          "\nVenda: " +
          m.price +
          "\nComissão simulada: " +
          m.commission +
          "\nEncaminhe ao cliente apenas o card e a mensagem de inscrição. Nenhum repasse real.",
      );
      this.notice.set("Condições copiadas!");
    } catch {
      this.error.set("Não foi possível copiar.");
    }
  }
  downloadOfferCard() {
    const m = this.offerMaterial();
    if (!m) return;
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#111111";
    ctx.fillRect(0, 0, 1080, 1080);
    ctx.fillStyle = "#fff";
    const wrap = (value: string, y: number, size: number, maxLines: number) => {
      ctx.font = `bold ${size}px Arial`;
      let line = "",
        lines: string[] = [];
      for (const word of value.split(/\s+/)) {
        const next = line ? line + " " + word : word;
        if (ctx.measureText(next).width > 900 && line) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      if (line) lines.push(line);
      lines.slice(0, maxLines).forEach((l, i) => {
        ctx.fillText(
          i === maxLines - 1 && lines.length > maxLines ? l + "…" : l,
          90,
          y + i * (size + 14),
          900,
        );
      });
    };
    ctx.font = "bold 30px Arial";
    ctx.fillText("EDUCAÇÃO NO TRÂNSITO", 90, 100);
    ctx.fillStyle = "#ff3b0a";
    ctx.fillText("HOMOLOGAÇÃO · SEM COBRANÇA REAL", 90, 155, 900);
    ctx.fillStyle = "#fff";
    wrap(m.title, 285, 60, 4);
    ctx.font = "bold 90px Arial";
    ctx.fillText(m.price, 90, 690, 900);
    ctx.font = "36px Arial";
    ctx.fillText("Inscrição pelo link da mensagem", 90, 790, 900);
    wrap(m.business, 940, 42, 2);
    canvas.toBlob((blob) => {
      if (!blob) {
        this.error.set("Falha ao gerar card.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "oferta-curso-homologacao.png";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, "image/png");
  }
  async generateOffer(p: PartnerProfile) {
    if (p.status !== "active") {
      this.error.set("Ative o parceiro antes de gerar uma oferta.");
      return;
    }
    this.offerDraft.set(p);
    this.offerMaterial.set(null);
    this.offerMessage.set("");
    this.offerUrl.set("");
    this.chooseOffer("");
    await this.loadCatalog();
    this.chooseOffer(this.availableCatalog[0]?.id || "");
  }
  async submitOffer() {
    const p = this.offerDraft();
    if (
      !p ||
      this.busy() ||
      this.catalogLoading() ||
      !this.availableCatalog.some((c) => c.id === this.offerCourse())
    )
      return;
    const price = this.offerPrice(),
      cost = this.offerCost(),
      commission = this.offerCommission();
    const cents = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);
    this.busy.set(true);
    this.error.set("");
    this.offerMessage.set("");
    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");
      if (!functions) throw Error();
      const r = await httpsCallable<unknown, { token: string }>(
        functions,
        "createCommercialOffer",
      )({
        partnerId: p.uid,
        courseId: this.offerCourse(),
        amountCents: cents(price),
        icetranCostCents: cents(cost),
        commissionCents: cents(commission),
      });
      const url = new URL("oferta/" + r.data.token, document.baseURI).href;
      this.offerPartner.set(p.uid);
      this.offerUrl.set(url);
      this.offerDraft.set(null);
      const title =
        this.adminCatalog().find((c) => c.id === this.offerCourse())?.title ||
        this.offerCourse();
      this.offerMaterial.set({
        title,
        business: p.business,
        price: this.money(cents(price) / 100),
        commission: this.money(cents(commission) / 100),
      });
      this.offerMessage.set(
        "HOMOLOGAÇÃO — " +
          title +
          "\nValor de teste: " +
          this.money(cents(price) / 100) +
          "\nCadastro e pagamento simulado: " +
          url +
          "\nNão há cobrança ou matrícula real.",
      );
    } catch {
      this.error.set(
        "Não foi possível gerar oferta. Confira os valores e as permissões.",
      );
    } finally {
      this.busy.set(false);
    }
  }
  async copyOffer() {
    try {
      await navigator.clipboard.writeText(this.offerMessage());
      this.notice.set("Oferta copiada!");
    } catch {
      this.error.set("Copie a mensagem manualmente.");
    }
  }
  offerWhatsapp(p: PartnerProfile) {
    const digits = p.phone.replace(/\D/g, "");
    return (
      "https://wa.me/" +
      (digits.length <= 11 ? "55" : "") +
      digits +
      "?text=" +
      encodeURIComponent(this.offerMessage())
    );
  }
  async saveFinance(p: PartnerProfile) {
    const pixKey = prompt("Chave Pix (use dados fictícios na homologação)");
    if (!pixKey) return;
    const holder = prompt("Titular da chave");
    if (!holder) return;
    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");
      if (!functions) throw Error();
      await httpsCallable(
        functions,
        "savePartnerFinance",
      )({ partnerId: p.uid, pixKey, holder });
      alert("Dados registrados, aguardando validação.");
    } catch {
      this.error.set("Falha ao registrar dados financeiros.");
    }
  }
  async testEnrollment(id: string) {
    try {
      const { httpsCallable } = await import("firebase/functions");
      const { functions } = await import("../core/firebase");
      if (!functions) throw Error();
      await httpsCallable(functions, "confirmTestEnrollment")({ orderId: id });
      await this.refreshCourseOrders();
    } catch {
      this.error.set("Falha na matrícula simulada.");
    }
  }
  get testCost() {
    return (
      this.courseOrders
        .orders()
        .filter(
          (o) => o.environment === "sandbox" && o.paymentStatus === "paid",
        )
        .reduce((n, o) => n + (o.icetranCostCents ?? 0), 0) / 100
    );
  }
  logout() {
    this.service.logout();
  }

  get simulatedSales() {
    return this.service
      .sales()
      .filter(
        (sale) => sale.simulated === true || sale.environment === "sandbox",
      );
  }

  get simulatedCommission() {
    return this.simulatedSales.reduce(
      (total, sale) => total + (Number(sale.commissionAmount) || 0),
      0,
    );
  }

  get simulatedRevenue() {
    return this.simulatedSales.reduce(
      (total, sale) => total + (Number(sale.amount) || 0),
      0,
    );
  }

  get simulatedCount() {
    return this.simulatedSales.length;
  }
}
