import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ConfirmationService, MessageService } from 'primeng/api';
import { App } from '../app';
import { ActivityWarningRulesPage } from '../pages/activity-warning-rules/activity-warning-rules.page';
import { ActivityWarningsPage } from '../pages/activity-warnings/activity-warnings.page';
import { AuthService } from '../services/auth.service';
import { SessionService } from '../services/session.service';
import { authInterceptor } from './auth.interceptor';

const reference = '21e31d51-8261-4e31-b978-de135de5c43e';
const publicMessage = 'The request could not be completed. Please try again.';
const privateMessage = "Table 'fixture_db.fixture_table' doesn't exist";

describe('Activity warning error messages', () => {
  let http: HttpTestingController;
  let root: ComponentFixture<App>;

  beforeEach(() => {
    // PrimeNG observa el tamaño de las pestañas. jsdom carece de ResizeObserver.
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        ConfirmationService,
        MessageService,
        { provide: AuthService, useValue: { currentRole: () => 'ADMIN', hasAnyRole: () => false } },
        { provide: SessionService, useValue: { clear: () => {} } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    root = TestBed.createComponent(App);
    root.detectChanges();
  });

  afterEach(() => {
    try {
      http.verify();
    } finally {
      TestBed.resetTestingModule();
      vi.unstubAllGlobals();
    }
  });

  async function expectToast(summary: string, detail: string): Promise<void> {
    await root.whenStable();
    root.detectChanges();
    const toasts = (root.nativeElement as HTMLElement).querySelectorAll('.p-toast-message');
    expect(toasts).toHaveLength(1);
    expect(toasts[0].querySelector('.p-toast-summary')?.textContent?.trim()).toBe(summary);
    expect(toasts[0].querySelector('.p-toast-detail')?.textContent?.trim()).toBe(detail);
    expect(toasts[0].textContent).not.toContain('fixture_db');
    expect(toasts[0].textContent).not.toContain('fixture_table');
  }

  it('shows only the public message and the server reference when rule queries fail', async () => {
    const page = TestBed.createComponent(ActivityWarningRulesPage);
    page.detectChanges();
    const failedRequests = http.match((req) => req.url.endsWith('/api/activity-warning-rule'));
    expect(failedRequests).toHaveLength(2);
    for (const request of failedRequests) {
      request.flush({ message: privateMessage }, {
        status: 500, statusText: 'Internal Server Error', headers: { 'X-Request-Id': reference },
      });
    }

    await expectToast('Could not load rules', `${publicMessage} Reference: ${reference}`);
  });

  it('shows a reference from the response body on the warnings page', async () => {
    const page = TestBed.createComponent(ActivityWarningsPage);
    page.detectChanges();
    http.expectOne((req) => req.url.endsWith('/api/activity-warning/staff')).flush(
      { ok: false, code: 'INTERNAL_ERROR', message: publicMessage, requestId: reference },
      { status: 500, statusText: 'Internal Server Error' },
    );

    await expectToast('Could not load warnings', `${publicMessage} Reference: ${reference}`);
  });

  it('keeps actionable validation messages in English', async () => {
    const page = TestBed.createComponent(ActivityWarningRulesPage);
    page.detectChanges();
    const requests = http.match((req) => req.url.endsWith('/api/activity-warning-rule'));
    const message = 'Search query is too long.';
    expect(requests).toHaveLength(2);
    for (const request of requests) {
      if (request.request.params.get('scope') === 'global') {
        request.flush({ rules: [], total: 0 });
      } else {
        request.flush({ ok: false, message }, { status: 400, statusText: 'Bad Request' });
      }
    }

    await expectToast('Could not load rules', message);
  });
});
