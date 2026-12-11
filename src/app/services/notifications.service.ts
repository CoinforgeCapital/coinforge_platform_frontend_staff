import { computed, inject, Injectable, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { ApiService, AppNotification } from './api.service';
import { SessionService } from './session.service';

const STORAGE_KEY = 'cf_staff_notifications';

/**
 * El backend conserva las notificaciones. La caché del navegador pertenece a la cuenta autenticada.
 */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly api = inject(ApiService);
  private readonly userId = inject(SessionService).userId;
  private readonly max = environment.notificationsMaxItems ?? 50;
  private readonly snapshot = signal<{ userId: string; items: AppNotification[] } | null>(null);
  private requestVersion = 0;

  readonly items = computed(() => {
    const snapshot = this.snapshot();
    return snapshot && snapshot.userId === this.userId() ? snapshot.items : [];
  });
  readonly unreadCount = computed(() => this.items().reduce((total, n) => (
    n.readAt ? total : total + Math.max(1, n.unreadCount ?? 1)
  ), 0));
  readonly hasUnread = computed(() => this.unreadCount() > 0);
  readonly badgeLabel = computed(() => {
    const count = this.unreadCount();
    return count > 99 ? '99+' : String(count);
  });

  constructor() {
    this.removeStored(STORAGE_KEY);
  }

  /** Nº de no leídas de un tipo concreto (p. ej. para badges de sección). */
  unreadCountByType(type: string): number {
    return this.items().reduce((total, n) => {
      if (n.type !== type || n.readAt) return total;
      return total + Math.max(1, n.unreadCount ?? 1);
    }, 0);
  }

  async hydrate(): Promise<void> {
    const userId = this.userId();
    if (!userId) return;

    const requestVersion = ++this.requestVersion;
    if (this.snapshot()?.userId !== userId) {
      this.snapshot.set({ userId, items: this.load(userId) });
    }

    try {
      const response = await this.api.listNotifications(1, this.max);
      // Una respuesta pendiente puede llegar tras salir o iniciar otra sesión.
      if (requestVersion !== this.requestVersion || userId !== this.userId()) return;
      this.save(userId, response.notifications ?? []);
    } catch {
      /* Si el backend no esta disponible, mantenemos la cache local existente. */
    }
  }

  push(item: AppNotification): void {
    this.mutate((list) => [item, ...list.filter((n) => n.id !== item.id)].slice(0, this.max));
  }

  markRead(id: string): void {
    const now = new Date().toISOString();
    if (this.mutate((list) => list.map((n) => (n.id === id ? { ...n, readAt: n.readAt ?? now } : n)))) {
      void this.api.markNotificationRead(id).catch(() => undefined);
    }
  }

  markAllRead(): void {
    const now = new Date().toISOString();
    if (this.mutate((list) => list.map((n) => (n.readAt ? n : { ...n, readAt: now })))) {
      void this.api.markAllNotificationsRead().catch(() => undefined);
    }
  }

  markTypeRead(type: string): void {
    const now = new Date().toISOString();
    if (this.mutate((list) => list.map((n) => (n.type === type && !n.readAt ? { ...n, readAt: now } : n)))) {
      void this.api.markNotificationTypeRead(type).catch(() => undefined);
    }
  }

  clear(): void {
    if (!this.mutate(() => [])) return;
    this.requestVersion++;
    void this.api.clearNotifications().catch(() => undefined);
  }

  clearLocal(): void {
    this.requestVersion++;
    const snapshot = this.snapshot();
    this.snapshot.set(null);
    if (snapshot) this.removeStored(this.storageKey(snapshot.userId));
  }

  private mutate(fn: (list: AppNotification[]) => AppNotification[]): boolean {
    const snapshot = this.snapshot();
    if (!snapshot || snapshot.userId !== this.userId()) return false;
    this.save(snapshot.userId, fn(snapshot.items));
    return true;
  }

  private storageKey(userId: string): string {
    return `${STORAGE_KEY}:${userId}`;
  }

  private load(userId: string): AppNotification[] {
    try {
      const raw = localStorage.getItem(this.storageKey(userId));
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? (parsed as AppNotification[]).slice(0, this.max) : [];
    } catch {
      return [];
    }
  }

  private save(userId: string, items: AppNotification[]): void {
    this.snapshot.set({ userId, items });
    try {
      localStorage.setItem(this.storageKey(userId), JSON.stringify(items));
    } catch {
      /* localStorage lleno o no disponible: lo ignoramos */
    }
  }

  private removeStored(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* La caché es opcional: el almacenamiento puede estar deshabilitado. */
    }
  }
}
