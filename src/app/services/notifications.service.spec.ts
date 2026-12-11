import { TestBed } from '@angular/core/testing';
import { ApiService, AppNotification, ListNotificationsResponse } from './api.service';
import { SessionService } from './session.service';
import { NotificationsService } from './notifications.service';

const storageKey = 'cf_staff_notifications';
const accountA: AppNotification = { id: 'notice-a', type: 'internal_message', title: 'Account A' };
const accountB: AppNotification = { id: 'notice-b', type: 'internal_message', title: 'Account B' };

function response(notification: AppNotification): ListNotificationsResponse {
  return { ok: true, notifications: [notification], total: 1, unreadTotal: 1, page: 1, pageSize: 50 };
}

function pendingResponse() {
  let resolve!: (value: ListNotificationsResponse) => void;
  const promise = new Promise<ListNotificationsResponse>((complete) => { resolve = complete; });
  return { promise, resolve };
}

describe('NotificationsService account isolation', () => {
  const listNotifications = vi.fn<() => Promise<ListNotificationsResponse>>();
  let session: SessionService;

  beforeEach(() => {
    listNotifications.mockReset();
    TestBed.configureTestingModule({
      providers: [{ provide: ApiService, useValue: { listNotifications } }],
    });
    session = TestBed.inject(SessionService);
  });

  afterEach(() => {
    for (const key of [storageKey, storageKey + ':a', storageKey + ':b']) {
      localStorage.removeItem(key);
    }
  });

  function signIn(id: string): void {
    session.set({ id, role: 'ADMIN', state: 'approved' });
  }

  it('only reads the active account cache and ignores an earlier account response', async () => {
    const requestA = pendingResponse();
    listNotifications.mockReturnValueOnce(requestA.promise).mockResolvedValueOnce(response(accountB));
    localStorage.setItem(storageKey, JSON.stringify([accountA]));
    localStorage.setItem(storageKey + ':a', JSON.stringify([accountA]));

    const service = TestBed.inject(NotificationsService);
    expect(service.items()).toEqual([]);
    expect(localStorage.getItem(storageKey)).toBeNull();

    signIn('a');
    const hydrateA = service.hydrate();
    expect(service.items()).toEqual([accountA]);
    service.clearLocal();
    session.clear();
    expect(service.items()).toEqual([]);

    signIn('b');
    const hydrateB = service.hydrate();
    expect(service.items()).toEqual([]);
    await hydrateB;
    requestA.resolve(response(accountA));
    await hydrateA;

    expect(service.items()).toEqual([accountB]);
    expect(localStorage.getItem(storageKey + ':a')).toBeNull();
    expect(localStorage.getItem(storageKey + ':b')).toBe(JSON.stringify([accountB]));
  });

  it('invalidates an earlier request even when the same user signs back in', async () => {
    const request = pendingResponse();
    listNotifications.mockReturnValueOnce(request.promise);
    const service = TestBed.inject(NotificationsService);
    signIn('a');
    const hydrate = service.hydrate();

    service.clearLocal();
    session.clear();
    signIn('a');
    request.resolve(response(accountA));
    await hydrate;

    expect(service.items()).toEqual([]);
    expect(localStorage.getItem(storageKey + ':a')).toBeNull();
  });
});
