import { CurrencyPipe } from "@angular/common";
import { Component, signal } from "@angular/core";
import { RouterLink } from "@angular/router";

import {
  catalogCourses,
  CatalogCourse,
} from "../data/homologation-catalog";

@Component({
  standalone: true,
  imports: [CurrencyPipe, RouterLink],
  templateUrl: "./homologation-catalog.component.html",
  styleUrls: [
    "./checkout.component.css",
    "./homologation-catalog.component.css",
  ],
})
export class HomologationCatalogComponent {
  readonly courses = catalogCourses();
  readonly selected = signal<CatalogCourse | null>(null);
  readonly copied = signal(false);

  select(item: CatalogCourse) {
    this.copied.set(false);
    this.selected.set(item);
  }

  dispatcherLink(reference: string): string {
    const origin = typeof location === "undefined" ? "" : location.origin;
    return `${origin}/comprar/${reference}`;
  }

  async copyLink(reference: string) {
    const link = this.dispatcherLink(reference);
    try {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
    } catch {
      this.copied.set(false);
    }
  }
}
