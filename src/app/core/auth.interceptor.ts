import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { MessageService } from 'primeng/api';
import { catchError, throwError } from 'rxjs';
import { environment } from '../../environments/environment';
import { SessionService } from '../services/session.service';
import { HTTP_ERROR_HANDLED_LOCALLY, SILENT_AUTH_ERROR } from './http-context';

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];
const CSRF_COOKIE = 'csrf_token_staff';
const CSRF_HEADER = 'X-CSRF-Token';
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const session = inject(SessionService);
  const messages = inject(MessageService);
  const router = inject(Router);

  // El token de sesión viaja en una cookie HttpOnly: para que el navegador la envíe (y para
  // recibir la cookie en el login) las llamadas al backend van con `withCredentials`.
  // En las peticiones que modifican estado añadimos el token CSRF (double-submit): lo leemos
  // de la cookie `csrf_token` (NO HttpOnly) y lo reenviamos en la cabecera `X-CSRF-Token`.
  const isBackendCall = req.url.startsWith(environment.backendUrl);
  let authReq = req;
  if (isBackendCall) {
    const isMutating = !SAFE_METHODS.includes(req.method.toUpperCase());
    const csrfToken = isMutating ? readCookie(CSRF_COOKIE) : null;
    authReq = req.clone({
      withCredentials: true,
      ...(csrfToken ? { setHeaders: { [CSRF_HEADER]: csrfToken } } : {}),
    });
  }

  return next(authReq).pipe(
    catchError((err: unknown) => {
      const error = err as HttpErrorResponse;
      const isNetworkError = error.status === 0;
      const isServerError = isBackendCall && error.status >= 500;
      const detail = isServerError ? serverErrorMessage(error) : extractErrorMessage(error, isNetworkError);
      const accountDeleted = isAccountDeletedError(error);
      const accountBlocked = isAccountBlockedError(error);
      // Peticiones marcadas como "silenciosas" (p. ej. el probe de sesión) no muestran UI.
      const silent = req.context.get(SILENT_AUTH_ERROR);

      if (error.status === 401 || accountDeleted || accountBlocked) {
        // Cookie ausente/expirada o cuenta no operativa: limpiamos la sesión en memoria.
        session.clear();
        if (!silent) {
          messages.add({
            severity: 'warn',
            summary: accountDeleted || accountBlocked ? 'Account unavailable' : 'Session expired',
            detail: accountDeleted || accountBlocked ? detail : 'Your session has expired. Please sign in again.',
            life: 7000,
          });
          router.navigateByUrl('/auth/login');
        }
      } else if (!silent && !req.context.get(HTTP_ERROR_HANDLED_LOCALLY)) {
        messages.add({
          severity: isNetworkError ? 'warn' : 'error',
          summary: isNetworkError ? 'Connection failed' : 'Request failed',
          detail,
          life: 6000,
        });
      }

      return throwError(() => isNetworkError || isServerError ? withUserFacingMessage(error, detail) : err);
    }),
  );
};

/** Lee una cookie por nombre desde document.cookie (para el token CSRF, que NO es HttpOnly). */
function readCookie(name: string): string | null {
  const prefix = `${name}=`;
  for (const part of document.cookie.split('; ')) {
    if (part.startsWith(prefix)) return decodeURIComponent(part.slice(prefix.length));
  }
  return null;
}

function extractErrorMessage(error: HttpErrorResponse, isNetworkError: boolean): string {
  if (isNetworkError) return 'Could not connect to the server. Please try again later.';
  if (typeof error.error === 'string' && error.error.trim()) return error.error;
  if (typeof error.error?.message === 'string' && error.error.message.trim()) return error.error.message;
  if (error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

function serverErrorMessage(error: HttpErrorResponse): string {
  const message = 'The request could not be completed. Please try again.';
  const requestId = error.headers.get('X-Request-Id') ?? error.error?.requestId;
  return typeof requestId === 'string' && REQUEST_ID_PATTERN.test(requestId)
    ? `${message} Reference: ${requestId}`
    : message;
}

function withUserFacingMessage(error: HttpErrorResponse, message: string): HttpErrorResponse {
  const mutable = error as any;
  mutable.userMessage = message;
  mutable.message = message;
  mutable.error = { message };
  return error;
}

function isAccountDeletedError(error: HttpErrorResponse): boolean {
  return error.status === 403 && error.error?.code === 'account_deleted';
}

function isAccountBlockedError(error: HttpErrorResponse): boolean {
  return error.status === 403 && error.error?.code === 'account_blocked';
}
