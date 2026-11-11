import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { googleAuthRefreshInterceptor } from './core/http/google-auth-refresh.interceptor';
import { googleApiRetryInterceptor } from './core/http/google-api-retry.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([googleAuthRefreshInterceptor, googleApiRetryInterceptor]))
  ]
};