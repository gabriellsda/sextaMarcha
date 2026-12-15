import { Component, inject, signal } from "@angular/core";
import { CurrencyPipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { httpsCallable } from "firebase/functions";

import { environment } from "../../environments/environment";
import { functions } from "../core/firebase";

import {
  buildMatriculaEnvelope,
  MatriculaEnvelope,
  matriculaHasFinanceiro,
} from "../core/matricula-draft";
import { offerByReference } from "../data/homologation-catalog";
import { confirmarPagamentoMock } from "../core/pagamento-mock";
import { StudentEnrollment } from "../models/enrollment.model";

type CheckoutStep = "cadastro" | "pagamento" | "retorno";

const CATEGORIES = ["A", "B", "AB", "C", "D", "E", "AC", "AD", "AE"];

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

function validCpf(value: string): boolean {
  const cpf = digits(value);
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  for (let size = 9; size <= 10; size++) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(cpf[i]) * (size + 1 - i);
    const remainder = (sum * 10) % 11;
    const expected = remainder === 10 ? 0 : remainder;
    if (expected !== Number(cpf[size])) return false;
  }
  return true;
}

function validBirth(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    date.getTime() < Date.now()
  );
}

interface SavedCadastro {
  student: StudentEnrollment;
  rg: string;
  renach: string;
  consent: boolean;
}

@Component({
  standalone: true,
  imports: [CurrencyPipe, FormsModule, RouterLink],
  templateUrl: "./checkout.component.html",
  styleUrl: "./checkout.component.css",
})
export class CheckoutComponent {
  private readonly route = inject(ActivatedRoute);
  readonly token = this.route.snapshot.paramMap.get("token") ?? "";
  readonly pedidoToken = /^[a-f0-9]{64}$/.test(this.token);
  readonly modoTesteLocal =
    environment.pagamentoSimulado === true &&
    typeof location !== "undefined" &&
    ["localhost", "127.0.0.1"].includes(location.hostname);
  readonly course = this.pedidoToken ? null : offerByReference(this.token);
  readonly statusPedido = signal<{
    courseTitle: string;
    amountCents: number;
    paymentStatus: string;
    enrollmentStatus: string;
    acesso: string;
  } | null>(null);
  readonly categories = CATEGORIES;
  readonly step = signal<CheckoutStep>("cadastro");
  readonly error = signal("");
  readonly prepared = signal<MatriculaEnvelope | null>(null);
  readonly acesso = signal("");
  readonly valorMockCentavos = this.course?.priceCents ?? null;
  /** O mock não grava o pedido como pago. */
  readonly orderMarkedPaid = false;
  private enviando = false;
  consent = false;
  rg = "";
  renach = "";

  student: StudentEnrollment = {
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

  constructor() {
    this.restoreCadastro();
    if (this.pedidoToken) void this.carregarStatus();
  }

  async carregarStatus() {
    if (!functions) {
      this.error.set("Pagamento indisponível.");
      return;
    }
    try {
      const fn = httpsCallable<
        { token: string },
        {
          courseTitle: string;
          amountCents: number;
          paymentStatus: string;
          enrollmentStatus?: string;
          acesso?: string;
        }
      >(functions, "getPublicCheckout");
      const result = await fn({ token: this.token });
      this.statusPedido.set({
        courseTitle: result.data.courseTitle,
        amountCents: result.data.amountCents,
        paymentStatus: result.data.paymentStatus,
        enrollmentStatus: result.data.enrollmentStatus ?? "not_requested",
        acesso: result.data.acesso ?? "",
      });
      this.error.set("");
    } catch {
      this.error.set("Pedido indisponível.");
    }
  }

  async pagarMercadoPago() {
    if (this.enviando || this.modoTesteLocal) return;
    if (!functions) {
      this.error.set("Pagamento indisponível.");
      return;
    }
    this.enviando = true;
    this.error.set("");
    try {
      const fn = httpsCallable<{ token: string }, { url: string }>(
        functions,
        "createMercadoPagoCheckout",
      );
      const result = await fn({ token: this.token });
      if (!result.data.url.startsWith("https://")) {
        this.error.set("Pagamento indisponível.");
        return;
      }
      location.assign(result.data.url);
    } catch {
      this.error.set("Pagamento indisponível.");
    } finally {
      this.enviando = false;
    }
  }

  saveAndContinue() {
    if (!this.course || this.course.priceCents == null) {
      this.error.set("Preço a confirmar.");
      return;
    }
    if (!this.studentReady()) {
      this.error.set("Confira os dados do aluno antes de continuar.");
      return;
    }
    this.persistCadastro();
    this.error.set("");
    this.step.set("pagamento");
  }

  backToCadastro() {
    this.error.set("");
    this.prepared.set(null);
    this.acesso.set("");
    this.step.set("cadastro");
  }

  async confirmMockPayment() {
    if (!this.modoTesteLocal) {
      this.error.set("O pagamento abre no Mercado Pago.");
      return;
    }
    if (this.enviando) return;
    if (!this.course || this.course.priceCents == null) {
      this.error.set("Preço a confirmar.");
      this.step.set("cadastro");
      return;
    }
    if (!this.studentReady()) {
      this.error.set("Confira os dados do aluno antes de continuar.");
      this.step.set("cadastro");
      return;
    }
    const valorCentavos = this.course.priceCents;
    this.persistCadastro();
    let envelope: MatriculaEnvelope;
    try {
      envelope = buildMatriculaEnvelope(this.student, this.course, {
        rg: this.rg,
        renach: this.renach,
      });
    } catch {
      this.error.set("Não foi possível concluir.");
      return;
    }
    if (matriculaHasFinanceiro(envelope)) {
      this.error.set("Não foi possível concluir.");
      return;
    }
    let pagamento;
    try {
      pagamento = confirmarPagamentoMock(valorCentavos);
    } catch {
      this.error.set("Não foi possível concluir.");
      return;
    }
    if (!pagamento.confirmado || this.orderMarkedPaid) {
      this.error.set("Não foi possível concluir.");
      return;
    }
    this.prepared.set(envelope);
    this.enviando = true;
    try {
      const response = await fetch("/matricula", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pagamento, matriculas: envelope.matriculas }),
      });
      const payload = (await response.json().catch(() => null)) as {
        http?: unknown;
        acesso?: unknown;
      } | null;
      const http = typeof payload?.http === "number" ? payload.http : 0;
      const acesso = typeof payload?.acesso === "string" ? payload.acesso : "";
      if (http !== 201 || !acesso) {
        this.error.set("Não foi possível concluir.");
        return;
      }
      this.acesso.set(acesso);
      this.error.set("");
      this.step.set("retorno");
    } catch {
      this.error.set("Não foi possível concluir.");
    } finally {
      this.enviando = false;
    }
  }

  private storageKey(): string {
    return `sm-homologacao-cadastro:${this.token}`;
  }

  private persistCadastro() {
    if (typeof sessionStorage === "undefined") return;
    const saved: SavedCadastro = {
      student: this.student,
      rg: this.rg,
      renach: this.renach,
      consent: this.consent,
    };
    sessionStorage.setItem(this.storageKey(), JSON.stringify(saved));
  }

  private restoreCadastro() {
    if (typeof sessionStorage === "undefined" || !this.course) return;
    const raw = sessionStorage.getItem(this.storageKey());
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as SavedCadastro;
      if (!saved?.student?.address) return;
      this.student = saved.student;
      this.rg = saved.rg ?? "";
      this.renach = saved.renach ?? "";
      this.consent = saved.consent === true;
    } catch {
      sessionStorage.removeItem(this.storageKey());
    }
  }

  private studentReady(): boolean {
    const student = this.student;
    const address = student.address;
    const email = student.email.trim().toLowerCase();
    const state = address.state.trim().toUpperCase();
    const category = student.cnhCategory.trim().toUpperCase();
    return (
      student.fullName.trim().length >= 3 &&
      validCpf(student.document) &&
      validBirth(student.dateOfBirth) &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) &&
      /^\d{10,13}$/.test(digits(student.phone)) &&
      /^\d{9,12}$/.test(digits(student.cnh)) &&
      CATEGORIES.includes(category) &&
      /^\d{8}$/.test(digits(address.zipCode)) &&
      address.street.trim().length > 0 &&
      address.number.trim().length > 0 &&
      address.district.trim().length > 0 &&
      address.city.trim().length > 0 &&
      /^[A-Za-z]{2}$/.test(state) &&
      this.consent
    );
  }
}
