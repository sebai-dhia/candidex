import '@angular/compiler';
import { HttpErrorResponse, HttpHeaders, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injector, runInInjectionContext } from '@angular/core';
import { lastValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { Auth } from '../services/auth';
import { googleAuthRefreshInterceptor } from './google-auth-refresh.interceptor';

const SHEETS_URL = 'https://sheets.googleapis.com/v4/spreadsheets/abc/values/A:A';

function unauthorized(url: string) {
  return new HttpErrorResponse({ status: 401, url });
}

function run(req: HttpRequest<unknown>, next: (r: HttpRequest<unknown>) => ReturnType<typeof of>, auth: object) {
  const injector = Injector.create({ providers: [{ provide: Auth, useValue: auth }] });
  return lastValueFrom(
    runInInjectionContext(injector, () => googleAuthRefreshInterceptor(req, next as never)) as ReturnType<typeof of>
  );
}

function bearerRequest(url: string, token: string) {
  return new HttpRequest('GET', url, { headers: new HttpHeaders({ Authorization: `Bearer ${token}` }) });
}

describe('googleAuthRefreshInterceptor', () => {
  it('replays the request once with a fresh token after a 401', async () => {
    const auth = { refreshRejectedToken: vi.fn().mockResolvedValue('fresh') };
    const next = vi
      .fn()
      .mockReturnValueOnce(throwError(() => unauthorized(SHEETS_URL)))
      .mockReturnValueOnce(of(new HttpResponse({ status: 200 })));

    await run(bearerRequest(SHEETS_URL, 'stale'), next, auth);

    expect(auth.refreshRejectedToken).toHaveBeenCalledWith('stale');
    expect(next).toHaveBeenCalledTimes(2);
    expect(next.mock.calls[1][0].headers.get('Authorization')).toBe('Bearer fresh');
  });

  it('surfaces a second 401 instead of looping', async () => {
    const auth = { refreshRejectedToken: vi.fn().mockResolvedValue('fresh') };
    const next = vi.fn().mockImplementation(() => throwError(() => unauthorized(SHEETS_URL)));

    await expect(run(bearerRequest(SHEETS_URL, 'stale'), next, auth)).rejects.toMatchObject({ status: 401 });
    expect(next).toHaveBeenCalledTimes(2);
  });

  it('does not touch other errors', async () => {
    const auth = { refreshRejectedToken: vi.fn() };
    const next = vi
      .fn()
      .mockReturnValue(throwError(() => new HttpErrorResponse({ status: 403, url: SHEETS_URL })));

    await expect(run(bearerRequest(SHEETS_URL, 'stale'), next, auth)).rejects.toMatchObject({ status: 403 });
    expect(auth.refreshRejectedToken).not.toHaveBeenCalled();
  });

  it('never refreshes or forwards the token for non-Google hosts', async () => {
    const url = 'https://api.example.com/data';
    const auth = { refreshRejectedToken: vi.fn() };
    const next = vi.fn().mockReturnValue(throwError(() => unauthorized(url)));

    await expect(run(bearerRequest(url, 'other'), next, auth)).rejects.toMatchObject({ status: 401 });
    expect(auth.refreshRejectedToken).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
