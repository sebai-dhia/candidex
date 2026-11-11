import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, switchMap, throwError } from 'rxjs';

import { Auth } from '../services/auth';
import { isGoogleApisUrl } from './google-api-retry.policy';

const BEARER_PREFIX = 'Bearer ';

/**
 * When Google rejects the access token (401), fetch a fresh one quietly and
 * replay the request once. A second 401 is surfaced to the caller.
 */
export const googleAuthRefreshInterceptor: HttpInterceptorFn = (req, next) => {
  const authorization = req.headers.get('Authorization');
  if (!isGoogleApisUrl(req.url) || !authorization?.startsWith(BEARER_PREFIX)) {
    return next(req);
  }

  const auth = inject(Auth);
  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
        return throwError(() => error);
      }

      return from(auth.refreshRejectedToken(authorization.slice(BEARER_PREFIX.length))).pipe(
        switchMap((token) =>
          next(req.clone({ setHeaders: { Authorization: `${BEARER_PREFIX}${token}` } }))
        )
      );
    })
  );
};
