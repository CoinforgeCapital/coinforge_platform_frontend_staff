import { Component, computed, inject, signal, ViewChild } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { ConfirmationService, MessageService } from 'primeng/api';
import { DialogModule } from 'primeng/dialog';
import { TableLazyLoadEvent, TableModule } from 'primeng/table';

import {
  ActivityWarningRule,
  ActivityWarningRuleRecommendedAction,
  ActivityWarningRuleScope,
  ActivityWarningRuleSeverity,
  ActivityWarningRuleTriggerMode,
  ActivityWarningRuleType,
  ActivityWarningRuleWindowMode,
  ApiService,
  StaffUser,
  UpsertActivityWarningRuleRequest,
} from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { STAFF_ROLES } from '../../core/staff-permissions';
import { UserAutocompleteComponent } from '../../shared/user-autocomplete/user-autocomplete.component';
import { formatFiatAmount } from '../../shared/amount-format';

type RuleSortBy = 'createdAt' | 'updatedAt' | 'name' | 'scope' | 'ruleType' | 'active' | 'clientEmail';
type SortDir = 'asc' | 'desc';

const RULE_TYPE_OPTIONS: { value: ActivityWarningRuleType; label: string; description: string }[] = [
  {
    value: 'SINGLE_TRANSACTION_AMOUNT',
    label: 'Single transaction amount',
    description: 'Triggers from the EUR amount of one transaction.',
  },
  {
    value: 'TOTAL_AMOUNT_CROSSED',
    label: 'Total amount crossed',
    description: 'Triggers once when lifetime EUR volume crosses the threshold.',
  },
  {
    value: 'AMOUNT_IN_PERIOD',
    label: 'Amount in period',
    description: 'Triggers when rolling EUR volume reaches the threshold.',
  },
  {
    value: 'TRANSACTION_COUNT_IN_PERIOD',
    label: 'Transaction count in period',
    description: 'Triggers when transaction count reaches the threshold.',
  },
];

@Component({
  selector: 'app-activity-warning-rules-page',
  standalone: true,
  imports: [FormsModule, ReactiveFormsModule, TableModule, DialogModule, UserAutocompleteComponent],
  templateUrl: './activity-warning-rules.page.html',
  styleUrl: './activity-warning-rules.page.css',
})
export class ActivityWarningRulesPage {
  @ViewChild('clientSearch') clientSearch?: UserAutocompleteComponent;

  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  private readonly messages = inject(MessageService);
  private readonly confirm = inject(ConfirmationService);

  readonly rowsPerPageOptions = [10, 25, 50];
  readonly ruleTypeOptions = RULE_TYPE_OPTIONS;
  readonly scopeOptions: { value: ActivityWarningRuleScope; label: string }[] = [
    { value: 'global', label: 'Global' },
    { value: 'client', label: 'Client' },
  ];
  readonly triggerModeOptions: { value: ActivityWarningRuleTriggerMode; label: string }[] = [
    { value: 'per_transaction', label: 'Per transaction' },
    { value: 'active_warning_only', label: 'Only while no active warning exists' },
    { value: 'first_threshold_crossing', label: 'First threshold crossing' },
  ];
  readonly severityOptions: { value: ActivityWarningRuleSeverity; label: string }[] = [
    { value: 'review', label: 'Review' },
    { value: 'high_risk', label: 'High risk' },
  ];
  readonly actionOptions: { value: ActivityWarningRuleRecommendedAction; label: string }[] = [
    { value: 'manual_review', label: 'Manual review' },
    { value: 'request_documentation', label: 'Request documentation' },
  ];

  readonly rules = signal<ActivityWarningRule[]>([]);
  readonly globalRules = signal<ActivityWarningRule[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly pageSize = signal(10);
  readonly sortBy = signal<RuleSortBy>('createdAt');
  readonly sortDir = signal<SortDir>('desc');
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly search = signal('');
  readonly editorOpen = signal(false);
  readonly editing = signal<ActivityWarningRule | null>(null);
  readonly selectedClient = signal<StaffUser | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  readonly isCompliance = computed(() => this.auth.currentRole() === STAFF_ROLES.compliance);
  readonly canChooseGlobalScope = computed(() => !this.isCompliance());
  readonly title = computed(() => this.editing() ? 'Edit activity warning rule' : 'Create activity warning rule');

  readonly form = this.fb.group({
    name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(160)]],
    description: [''],
    scope: ['global' as ActivityWarningRuleScope, [Validators.required]],
    clientId: [''],
    replacesRuleId: [''],
    ruleType: ['SINGLE_TRANSACTION_AMOUNT' as ActivityWarningRuleType, [Validators.required]],
    amountThresholdEur: ['10000'],
    transactionCountThreshold: [null as number | null],
    windowDays: [null as number | null],
    windowMode: ['none' as ActivityWarningRuleWindowMode, [Validators.required]],
    triggerMode: ['per_transaction' as ActivityWarningRuleTriggerMode, [Validators.required]],
    severity: ['review' as ActivityWarningRuleSeverity, [Validators.required]],
    recommendedAction: ['manual_review' as ActivityWarningRuleRecommendedAction, [Validators.required]],
    active: [true],
  });

  constructor() {
    void Promise.all([this.load(), this.loadGlobalRules()]);
  }

  async load(showLoading = true): Promise<void> {
    if (showLoading) this.loading.set(true);
    try {
      const res = await this.api.listActivityWarningRules({
        page: this.page(),
        pageSize: this.pageSize(),
        q: this.searchTerm(),
        sortBy: this.sortBy(),
        sortDir: this.sortDir(),
      });
      this.rules.set(res.rules ?? []);
      this.total.set(res.total ?? 0);
    } catch (err) {
      this.toast('error', 'Could not load rules', this.errorOf(err));
    } finally {
      this.loading.set(false);
    }
  }

  async loadGlobalRules(): Promise<void> {
    try {
      const res = await this.api.listActivityWarningRules({
        page: 1,
        pageSize: 100,
        scope: 'global',
        active: true,
        sortBy: 'name',
        sortDir: 'asc',
      });
      this.globalRules.set(res.rules ?? []);
    } catch {
      this.globalRules.set([]);
    }
  }

  refresh(): void {
    void Promise.all([this.load(), this.loadGlobalRules()]);
  }

  onLazyLoad(event: TableLazyLoadEvent): void {
    const rows = event.rows ?? this.pageSize();
    const first = event.first ?? 0;
    this.pageSize.set(rows);
    this.page.set(Math.floor(first / rows) + 1);
    this.sortBy.set(this.sortFieldForBackend(event.sortField));
    this.sortDir.set(event.sortOrder === 1 ? 'asc' : 'desc');
    void this.load();
  }

  onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      this.page.set(1);
      void this.load();
    }, 300);
  }

  clearSearch(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.search.set('');
    this.page.set(1);
    void this.load();
  }

  openCreate(): void {
    this.editing.set(null);
    this.selectedClient.set(null);
    this.clientSearch?.reset();
    this.form.reset({
      name: '',
      description: '',
      scope: this.canChooseGlobalScope() ? 'global' : 'client',
      clientId: '',
      replacesRuleId: '',
      ruleType: 'SINGLE_TRANSACTION_AMOUNT',
      amountThresholdEur: '10000',
      transactionCountThreshold: null,
      windowDays: null,
      windowMode: 'none',
      triggerMode: 'per_transaction',
      severity: 'review',
      recommendedAction: 'request_documentation',
      active: true,
    });
    this.editorOpen.set(true);
  }

  openEdit(rule: ActivityWarningRule): void {
    this.editing.set(rule);
    this.selectedClient.set(rule.client ? ({ id: rule.client.id, email: rule.client.email } as StaffUser) : null);
    this.form.reset({
      name: rule.name,
      description: rule.description ?? '',
      scope: rule.scope,
      clientId: rule.client?.id ?? '',
      replacesRuleId: rule.replacesRule?.id ?? '',
      ruleType: rule.ruleType,
      amountThresholdEur: rule.amountThresholdEur ?? '',
      transactionCountThreshold: rule.transactionCountThreshold ?? null,
      windowDays: rule.windowDays ?? null,
      windowMode: rule.windowMode,
      triggerMode: rule.triggerMode,
      severity: rule.severity,
      recommendedAction: rule.recommendedAction,
      active: rule.active,
    });
    this.editorOpen.set(true);
  }

  closeEditor(): void {
    this.editorOpen.set(false);
    this.editing.set(null);
    this.selectedClient.set(null);
  }

  selectClient(user: StaffUser): void {
    this.selectedClient.set(user);
    this.form.patchValue({ clientId: user.id, scope: 'client' });
  }

  onScopeChange(): void {
    if (this.isCompliance()) {
      this.form.patchValue({ scope: 'client' });
      return;
    }
    if (this.form.controls.scope.value === 'global') {
      this.selectedClient.set(null);
      this.form.patchValue({ clientId: '', replacesRuleId: '' });
      this.clientSearch?.reset();
    }
  }

  onRuleTypeChange(): void {
    const type = this.form.controls.ruleType.value as ActivityWarningRuleType;
    if (type === 'SINGLE_TRANSACTION_AMOUNT') {
      this.form.patchValue({
        amountThresholdEur: this.form.controls.amountThresholdEur.value || '10000',
        transactionCountThreshold: null,
        windowDays: null,
        windowMode: 'none',
        triggerMode: 'per_transaction',
      });
    } else if (type === 'TOTAL_AMOUNT_CROSSED') {
      this.form.patchValue({
        amountThresholdEur: this.form.controls.amountThresholdEur.value || '50000',
        transactionCountThreshold: null,
        windowDays: null,
        windowMode: 'lifetime',
        triggerMode: 'first_threshold_crossing',
      });
    } else if (type === 'AMOUNT_IN_PERIOD') {
      this.form.patchValue({
        amountThresholdEur: this.form.controls.amountThresholdEur.value || '10000',
        transactionCountThreshold: null,
        windowDays: this.form.controls.windowDays.value || 1,
        windowMode: 'rolling_days',
        triggerMode: 'active_warning_only',
      });
    } else {
      this.form.patchValue({
        amountThresholdEur: '',
        transactionCountThreshold: this.form.controls.transactionCountThreshold.value || 3,
        windowDays: this.form.controls.windowDays.value || 1,
        windowMode: 'rolling_days',
        triggerMode: 'active_warning_only',
      });
    }
  }

  async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    let payload: UpsertActivityWarningRuleRequest;
    try {
      payload = this.buildPayload();
    } catch (err) {
      this.toast('error', 'Invalid rule', this.errorOf(err));
      return;
    }

    this.saving.set(true);
    try {
      const current = this.editing();
      const res = current
        ? await this.api.updateActivityWarningRule(current.id, payload)
        : await this.api.createActivityWarningRule(payload);
      this.toast('success', current ? 'Rule updated' : 'Rule created', res.message ?? 'Rule saved.');
      this.closeEditor();
      await Promise.all([this.load(false), this.loadGlobalRules()]);
    } catch (err) {
      this.toast('error', 'Could not save rule', this.errorOf(err));
    } finally {
      this.saving.set(false);
    }
  }

  deleteRule(rule: ActivityWarningRule): void {
    if (!this.canWriteRule(rule)) return;
    this.confirm.confirm({
      header: 'Delete activity warning rule',
      message: `Delete "${rule.name}"? Existing warnings keep their rule snapshot.`,
      icon: 'pi pi-exclamation-triangle',
      acceptLabel: 'Delete',
      rejectLabel: 'Cancel',
      acceptButtonStyleClass: 'p-button-danger',
      rejectButtonStyleClass: 'p-button-text',
      accept: async () => {
        try {
          const res = await this.api.deleteActivityWarningRule(rule.id);
          this.toast('success', 'Rule deleted', res.message ?? 'Rule deleted.');
          await Promise.all([this.load(false), this.loadGlobalRules()]);
        } catch (err) {
          this.toast('error', 'Could not delete rule', this.errorOf(err));
        }
      },
    });
  }

  canWriteRule(rule: ActivityWarningRule): boolean {
    if (!this.isCompliance()) return true;
    return rule.scope === 'client';
  }

  ruleTypeLabel(type?: string | null): string {
    return RULE_TYPE_OPTIONS.find((item) => item.value === type)?.label ?? this.pretty(type);
  }

  ruleTypeDescription(): string {
    const type = this.form.controls.ruleType.value;
    return RULE_TYPE_OPTIONS.find((item) => item.value === type)?.description ?? '';
  }

  pretty(value?: string | null): string {
    if (!value) return '-';
    const normalized = value.toLowerCase().replace(/_/g, ' ');
    return normalized.charAt(0).toUpperCase() + normalized.slice(1);
  }

  formatAmount(value?: string | null): string {
    return formatFiatAmount(value);
  }

  formatDate(value?: string | null): string {
    if (!value) return '-';
    const date = new Date(value);
    return isNaN(date.getTime()) ? value : date.toLocaleString();
  }

  private buildPayload(): UpsertActivityWarningRuleRequest {
    const raw = this.form.getRawValue();
    const scope = this.isCompliance() ? 'client' : (raw.scope as ActivityWarningRuleScope);
    const type = raw.ruleType as ActivityWarningRuleType;
    const clientId = scope === 'client' ? String(raw.clientId || '').trim() : null;
    if (scope === 'client' && !clientId) {
      throw new Error('Select a client for client-scoped rules.');
    }

    const payload: UpsertActivityWarningRuleRequest = {
      name: String(raw.name ?? '').trim(),
      description: String(raw.description ?? '').trim() || null,
      scope,
      clientId,
      replacesRuleId: scope === 'client' ? (String(raw.replacesRuleId ?? '').trim() || null) : null,
      ruleType: type,
      amountThresholdEur: null,
      transactionCountThreshold: null,
      windowDays: null,
      windowMode: raw.windowMode as ActivityWarningRuleWindowMode,
      triggerMode: raw.triggerMode as ActivityWarningRuleTriggerMode,
      severity: raw.severity as ActivityWarningRuleSeverity,
      recommendedAction: raw.recommendedAction as ActivityWarningRuleRecommendedAction,
      active: Boolean(raw.active),
    };

    if (
      type === 'SINGLE_TRANSACTION_AMOUNT' ||
      type === 'TOTAL_AMOUNT_CROSSED' ||
      type === 'AMOUNT_IN_PERIOD'
    ) {
      payload.amountThresholdEur = String(raw.amountThresholdEur ?? '').trim().replace(',', '.');
    }

    if (type === 'TRANSACTION_COUNT_IN_PERIOD') {
      payload.transactionCountThreshold = Number(raw.transactionCountThreshold);
    }

    if (type === 'AMOUNT_IN_PERIOD' || type === 'TRANSACTION_COUNT_IN_PERIOD') {
      payload.windowDays = Number(raw.windowDays);
    }

    if (type === 'SINGLE_TRANSACTION_AMOUNT') payload.windowMode = 'none';
    if (type === 'TOTAL_AMOUNT_CROSSED') payload.windowMode = 'lifetime';
    if (type === 'AMOUNT_IN_PERIOD' || type === 'TRANSACTION_COUNT_IN_PERIOD') payload.windowMode = 'rolling_days';

    return payload;
  }

  private searchTerm(): string | undefined {
    return this.search().trim() || undefined;
  }

  private sortFieldForBackend(field: string | string[] | undefined | null): RuleSortBy {
    const value = Array.isArray(field) ? field[0] : field;
    switch (value) {
      case 'client.email':
        return 'clientEmail';
      case 'name':
      case 'scope':
      case 'ruleType':
      case 'active':
      case 'updatedAt':
      case 'createdAt':
        return value;
      default:
        return 'createdAt';
    }
  }

  private toast(severity: 'success' | 'error', summary: string, detail: string): void {
    this.messages.add({ severity, summary, detail, life: severity === 'error' ? 6000 : 4000 });
  }

  private errorOf(err: unknown): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    if (typeof e.error?.message === 'string' && e.error.message.trim()) return e.error.message;
    if (typeof e.message === 'string' && e.message.trim()) return e.message;
    return 'The request could not be completed.';
  }
}
