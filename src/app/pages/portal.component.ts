import { Component, inject, signal, OnInit, OnDestroy } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { Subscription } from "rxjs";
import { FormsModule } from "@angular/forms";
import { CurrencyPipe, DecimalPipe } from "@angular/common";
import { RouterLink } from "@angular/router";

import { CommercialService } from "../core/commercial.service";
import { CATALOGO_4201 } from "../data/catalogo-4201";
import { Course, findCourse } from "../data/courses";
import {
  DashboardLayoutComponent,
  DashboardSection,
} from "../layouts/dashboard/dashboard-layout.component";
import {
  CourseOrdersService,
  StudentOrderInput,
  CourseOrderSummary,
} from "../core/course-orders.service";

type SaleStep = "guide" | "details" | "student" | "review" | "success";

interface PortalCourse extends Course {
  priceCents: number | null;
}

const CONTEUDO_POR_CURSO: Record<string, string> = {
  "118": "reciclagem",
  "135": "preventiva",
  "120": "mopp",
  "121": "mopp",
  "122": "coletivo",
  "124": "coletivo",
  "125": "emergencia",
  "126": "emergencia",
  "127": "escolar",
  "128": "escolar",
  "129": "indivisivel",
  "130": "indivisivel",
};

const CURSO_DE_ATUALIZACAO = new Set(["121", "124", "126", "128", "130"]);

function cursosComerciais(): PortalCourse[] {
  return CATALOGO_4201.map((linha) => {
    const base = findCourse(CONTEUDO_POR_CURSO[linha.id] ?? "");
    if (!base) {
      throw new Error(`Curso sem apresentação: ${linha.id}`);
    }
    return {
      ...base,
      id: linha.id,
      title: linha.title,
      hours: CURSO_DE_ATUALIZACAO.has(linha.id) ? undefined : base.hours,
      offers: linha.priceCents == null ? [] : [linha.id],
      priceCents: linha.priceCents,
    };
  });
}

@Component({
  standalone: true,
  imports: [
    FormsModule,
    CurrencyPipe,
    DecimalPipe,
    RouterLink,
    DashboardLayoutComponent,
  ],
  templateUrl: "./portal.component.html",
  styleUrl: "./portal.component.css",
})
export class PortalComponent implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private routeSubscription?: Subscription;
  private courseQuerySubscription?: Subscription;
  readonly checkoutUrl = signal("");
  readonly checkoutCopied = signal(false);
  private readonly routeMap: Record<string, DashboardSection> = {
    cursos: "courses",
    "nova-venda": "new-sale",
    clientes: "customers",
    vendas: "sales",
    comissoes: "commissions",
    estabelecimento: "business",
  };
  ngOnInit() {
    this.courseQuerySubscription = this.route.queryParamMap.subscribe(params => {
      const requested = params.get("curso");
      const match = this.catalog.find((c) => c.id === requested);
      if (match) {
        this.selectedCourse.set(match);
        this.saleStep.set("details");
        this.section.set("new-sale");
      }
    });
    this.routeSubscription = this.route.paramMap.subscribe((params) => {
      const section = this.routeMap[params.get("section") ?? ""] ?? "overview";
      this.section.set(params.get("section") === "nova-venda" ? "new-sale" : section);
      if (["sales", "customers", "overview", "commissions"].includes(section))
        void this.refreshCourseOrders();
    });
  }
  ngOnDestroy() {
    this.routeSubscription?.unsubscribe();
    this.courseQuerySubscription?.unsubscribe();
  }
  private go(section: DashboardSection) {
    const slug = Object.keys(this.routeMap).find(
      (k) => this.routeMap[k] === section,
    );
    void this.router.navigate(slug ? ["/portal", slug] : ["/portal"]);
  }
  shareCheckout() {
    const url = this.checkoutUrl();
    if (!url) return;
    const message = `Olá! Seu cadastro foi realizado. Acesse seu link para conferir o curso e finalizar a inscrição (ambiente de homologação): ${url}`;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(message)}`,
      "_blank",
      "noopener,noreferrer",
    );
  }
  async copyCheckout() {
    if (!this.checkoutUrl()) return;
    try {
      await navigator.clipboard.writeText(this.checkoutUrl());
      this.checkoutCopied.set(true);
    } catch {
      this.orderError.set(
        "Não foi possível copiar automaticamente. Selecione o link e copie.",
      );
    }
  }
  async regenerateCheckout(orderId: string) {
    try {
      const token = await this.courseOrders.renewLink(orderId);
      this.checkoutUrl.set(`${window.location.origin}/comprar/${token}`);
      this.checkoutCopied.set(false);
      this.orderSuccess.set(
        "Link de compra gerado. Compartilhe com o cliente.",
      );
      this.saleStep.set("success");
      this.go("new-sale");
    } catch (e) {
      this.orderError.set(
        e instanceof Error ? e.message : "Não foi possível gerar o link.",
      );
    }
  }
  readonly service = inject(CommercialService);
  readonly courseOrders = inject(CourseOrdersService);

  readonly catalog = cursosComerciais();
  readonly section = signal<DashboardSection>("overview");

  readonly busy = signal(false);
  readonly error = signal("");
  readonly notice = signal("");

  readonly orderBusy = signal(false);
  readonly orderError = signal("");
  readonly orderSuccess = signal("");

  readonly selectedCourse = signal<PortalCourse | null>(null);
  readonly saleStep = signal<SaleStep>("guide");
  readonly categoryFilter = signal("Todos");
  readonly courseSearch = signal("");

  readonly categories = [
    "Todos",
    ...new Set(this.catalog.map((course) => course.category)),
  ];

  readonly saleTimeline = [
    {
      number: "01",
      title: "Identifique a necessidade",
      description:
        "Converse com o cliente e confirme qual formação ou atualização ele precisa.",
    },
    {
      number: "02",
      title: "Escolha o curso",
      description:
        "Confira público-alvo, requisitos, estado e disponibilidade da oferta.",
    },
    {
      number: "03",
      title: "Cadastre o aluno",
      description:
        "Preencha os dados necessários para registrar o pedido e preparar a matrícula.",
    },
    {
      number: "04",
      title: "Revise e confirme",
      description:
        "Confira os dados do aluno e as condições da oferta antes de criar o pedido.",
    },
    {
      number: "05",
      title: "Acompanhe o pagamento",
      description:
        "Envie o link por WhatsApp. O cliente confirma o pagamento na página de compra; você não precisa cobrar.",
    },
    {
      number: "06",
      title: "Acompanhe a matrícula",
      description:
        "Consulte a situação do pedido, da matrícula e da comissão no seu painel.",
    },
  ];

  email = "";
  password = "";

  orderConsent = false;
  orderRequestId: string | null = null;

  student: StudentOrderInput = this.emptyStudent();

  get filteredCourses(): PortalCourse[] {
    const search = this.courseSearch().trim().toLowerCase();
    const category = this.categoryFilter();

    return this.catalog.filter((course) => {
      const matchesCategory =
        category === "Todos" || course.category === category;

      const content = [
        course.title,
        course.category,
        course.audience,
        course.description,
      ]
        .join(" ")
        .toLowerCase();

      return matchesCategory && (!search || content.includes(search));
    });
  }

  get selectedOfferId(): string | null {
    const course = this.selectedCourse();
    return course?.priceCents != null ? course.id : null;
  }

  get canCreateTestOrder(): boolean {
    return this.selectedCourse()?.priceCents != null;
  }

  get selectedPrice(): number | null {
    const cents = this.selectedCourse()?.priceCents;
    return cents == null ? null : cents / 100;
  }

  private emptyStudent(): StudentOrderInput {
    return {
      fullName: "",
      document: "",
      dateOfBirth: "",
      email: "",
      phone: "",
      cnh: "",
      cnhCategory: "B",
      address: {
        zipCode: "",
        street: "",
        number: "",
        complement: "",
        district: "",
        city: "",
        state: "SC",
      },
    };
  }

  selectSection(section: DashboardSection) {
    this.go(section);

    if (["sales", "customers", "overview", "commissions"].includes(section)) {
      void this.refreshCourseOrders();
    }

    if (section === "new-sale" && !this.selectedCourse()) {
      this.saleStep.set("guide");
    }
  }

  openCatalog() {
    this.go("courses");
    this.orderError.set("");
  }

  openCourse(course: PortalCourse) {
    this.selectedCourse.set(course);
    this.saleStep.set("details");
    this.go("new-sale");

    this.orderError.set("");
    this.orderSuccess.set("");
  }

  startNewSale() {
    this.selectedCourse.set(null);
    this.saleStep.set("guide");
    this.student = this.emptyStudent();
    this.orderConsent = false;
    this.orderRequestId = null;

    this.orderError.set("");
    this.orderSuccess.set("");

    this.go("new-sale");
  }

  selectCourseForSale(course: PortalCourse) {
    this.openCourse(course);
  }

  continueToStudent() {
    if (!this.canCreateTestOrder) {
      this.orderError.set("Preço a confirmar.");
      return;
    }

    this.orderError.set("");
    this.saleStep.set("student");
  }

  continueToReview() {
    this.orderError.set("");

    if (!this.canCreateTestOrder) {
      this.orderError.set("Preço a confirmar.");
      return;
    }

    if (!this.orderConsent) {
      this.orderError.set("Confirme a autorização antes de continuar.");
      return;
    }

    this.saleStep.set("review");
  }

  backToStudent() {
    this.saleStep.set("student");
    this.orderError.set("");
  }

  backToDetails() {
    this.saleStep.set("details");
    this.orderError.set("");
  }

  async submitCourseOrder() {
    if (this.orderBusy()) return;

    this.orderBusy.set(true);
    this.orderError.set("");
    this.orderSuccess.set("");

    try {
      const course = this.selectedCourse();
      if (!course || course.priceCents == null) {
        throw new Error("Preço a confirmar.");
      }

      if (!this.orderConsent) {
        throw new Error("Confirme a autorização para o cadastro.");
      }

      if (!this.orderRequestId) {
        this.orderRequestId = crypto.randomUUID();
      }

      const created = await this.courseOrders.create(
        this.student,
        this.orderRequestId,
        course.id,
      );

      this.orderSuccess.set(
        `Cadastro realizado. Pedido: ${created.orderId.slice(0, 12)}. Compartilhe o link para o cliente concluir a compra.`,
      );

      this.checkoutUrl.set(
        created.checkoutToken
          ? `${window.location.origin}/comprar/${created.checkoutToken}`
          : "",
      );
      this.checkoutCopied.set(false);
      this.saleStep.set("success");
      await this.refreshCourseOrders();

      // Limpa os dados pessoais após a confirmação.
      this.student = this.emptyStudent();
      this.orderConsent = false;
      this.orderRequestId = null;
    } catch (e) {
      this.orderError.set(
        e instanceof Error ? e.message : "Não foi possível criar o pedido.",
      );
    } finally {
      this.orderBusy.set(false);
    }
  }

  async refreshCourseOrders() {
    try {
      await this.courseOrders.refresh();
    } catch {
      this.orderError.set("Falha ao consultar pedidos.");
    }
  }

  async login() {
    this.busy.set(true);
    this.error.set("");
    this.notice.set("");

    try {
      await this.service.login(this.email, this.password);
    } catch (error) {
      this.error.set(this.loginFailureMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  private loginFailureMessage(error: unknown): string {
    const code =
      error && typeof error === "object" && "code" in error
        ? String((error as { code: unknown }).code)
        : "";

    switch (code) {
      case "auth/invalid-credential":
      case "auth/wrong-password":
      case "auth/user-not-found":
      case "auth/invalid-email":
        return "E-mail ou senha incorretos. Confira os dois campos e tente de novo.";
      case "auth/user-disabled":
        return "Esta conta está desativada. Fale com o suporte da Sexta Marcha.";
      case "auth/too-many-requests":
        return "Muitas tentativas seguidas. Espere um pouco e tente de novo.";
      case "auth/network-request-failed":
        return "Sem conexão para entrar. Verifique a internet e tente de novo.";
      default:
        return "Não foi possível entrar. Confira o e-mail e a senha e tente de novo.";
    }
  }

  async reset() {
    this.error.set("");
    this.notice.set("");

    if (!this.email) {
      this.error.set("Informe seu e-mail para recuperar a senha.");
      return;
    }

    try {
      await this.service.resetPassword(this.email);
      this.notice.set(
        "Se houver uma conta com esse e-mail, você receberá instruções.",
      );
    } catch {
      this.error.set("Não foi possível enviar a recuperação.");
    }
  }

  async refresh() {
    this.error.set("");

    try {
      await Promise.all([this.service.refresh(), this.courseOrders.refresh()]);
    } catch {
      this.error.set("Não foi possível atualizar os dados.");
    }
  }

  get registeredClients() {
    const unique = new Map<string, CourseOrderSummary>();
    for (const order of this.courseOrders.orders()) {
      const key = (order.studentEmail || order.id).toLowerCase();
      if (!unique.has(key)) unique.set(key, order);
    }
    return [...unique.values()];
  }

  rotuloPagamento(order: CourseOrderSummary): string {
    if (order.paymentStatus === "paid" && order.gateway !== "mercadopago") {
      return "Pago (simulado)";
    }
    const rotulos: Record<string, string> = {
      draft: "Rascunho",
      pending: "Pendente",
      paid: "Pago",
      failed: "Falhou",
      expired: "Expirado",
      canceled: "Cancelado",
      refunded: "Estornado",
    };
    return rotulos[order.paymentStatus] || order.paymentStatus;
  }

  classePagamento(status: string): string {
    if (status === "paid") return "is-paid";
    if (status === "pending" || status === "draft") return "is-pending";
    return "is-failed";
  }

  rotuloMatricula(status: string): string {
    if (!status || status === "not_requested") return "";
    const rotulos: Record<string, string> = {
      processing: "Em andamento",
      confirmed: "Confirmada",
      failed: "Falhou",
      canceled: "Cancelada",
      simulated_confirmed: "Confirmada (teste)",
    };
    return rotulos[status] || status;
  }

  classeMatricula(status: string): string {
    if (status === "confirmed" || status === "simulated_confirmed") return "is-paid";
    if (status === "processing") return "is-pending";
    return "is-failed";
  }

  dataDoPedido(value: string | null | undefined): string {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  get pendingOrders() {
    return this.courseOrders
      .orders()
      .filter((o) => o.paymentStatus === "pending");
  }
  get paidSandboxOrders() {
    return this.courseOrders
      .orders()
      .filter((o) => o.paymentStatus === "paid" && o.environment === "sandbox");
  }
  get orderSimulatedRevenue() {
    return (
      this.paidSandboxOrders.reduce(
        (n, o) => n + (Number(o.amountCents) || 0),
        0,
      ) / 100
    );
  }
  get orderSimulatedCommission() {
    return (
      this.paidSandboxOrders.reduce(
        (n, o) => n + (Number(o.commissionCents) || 0),
        0,
      ) / 100
    );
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
    return this.paid.reduce(
      (total, sale) => total + (Number(sale.amount) || 0),
      0,
    );
  }

  get commission() {
    return this.paid.reduce(
      (total, sale) => total + (Number(sale.commissionAmount) || 0),
      0,
    );
  }

  get count() {
    return this.paid.length;
  }

  courseName(id: string) {
    return (
      this.catalog.find(
        (course) => course.id === id || course.offers?.includes(id),
      )?.title || id
    );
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

  logout() {
    void this.service.logout();
  }
}
