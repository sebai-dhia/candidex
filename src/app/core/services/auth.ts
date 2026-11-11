import { Injectable, inject, signal } from '@angular/core';

import { AuthStrategy, AuthToken } from './auth/auth.strategy';
import { ChromeAuthStrategy } from '../../infrastructure/chrome/chrome-auth.strategy';
import { WebFlowAuthStrategy } from './auth/web-flow-auth.strategy';
import { ChromeStorageService } from '../../infrastructure/chrome/chrome-storage.service';

/** Google access tokens last about an hour; used when the provider does not report a lifetime. */
const DEFAULT_TOKEN_LIFETIME_MS = 55 * 60 * 1000;
/** Refresh slightly early so a request never starts with a token about to expire. */
const TOKEN_EXPIRY_MARGIN_MS = 2 * 60 * 1000;
const SILENT_REFRESH_TIMEOUT_MS = 8_000;

interface GoogleTokenCache {
  googleToken?: string;
  googleTokenExpiry?: number;
}

interface GoogleTokenStorageShape {
  googleAuthCache?: GoogleTokenCache;
  googleToken?: string;
  googleTokenExpiry?: number;
}

const TOKEN_STORAGE_KEYS = ['googleAuthCache', 'googleToken', 'googleTokenExpiry'];

@Injectable({providedIn: 'root'})
export class Auth {
  private readonly storage = inject(ChromeStorageService);

  /** Whether the user has a valid cached Google token */
  isConnected = signal(false);
  /** Whether the auth service is currently initializing */
  isInitializing = signal(true);

  /** Cached token for the current session */
  private cachedToken: string | null = null;
  private cachedExpiry = 0;
  /** In-flight silent refresh, shared so concurrent callers trigger a single request. */
  private refreshing: Promise<string> | null = null;
  private strategy: AuthStrategy;

  constructor() {
    this.strategy = this.determineStrategy();
    void this.silentCheck();  // On service init, restore the cached token or refresh it silently
  }

  /** Detect browser and return the optimal auth strategy */
  private determineStrategy(): AuthStrategy {
    const ua = navigator.userAgent;

    // Chromium-based browsers all include "Chrome/" in the user agent,
    // so we must check that it's Chrome AND NOT one of the derivatives.
    const isOpera = ua.includes('OPR/') || ua.includes('Opera/');
    const isEdge = ua.includes('Edg/');
    const isVivaldi = ua.includes('Vivaldi/');
    // @ts-ignore - Brave hides its UA, but exposes a brave object on navigator
    const isBrave = navigator.brave !== undefined;

    const isPureChrome = ua.includes('Chrome/') && !isOpera && !isEdge && !isVivaldi && !isBrave;

    if (isPureChrome) {
      return new ChromeAuthStrategy();
    }

    // Universal fallback for Opera, Edge, Brave, Vivaldi, and future browsers
    return new WebFlowAuthStrategy();
  }

  /**
   * Race a promise against a timeout.
   * Guards chrome.identity calls that can hang indefinitely when the user
   * is in a partially-signed-in or ambiguous token state.
   */
  private async withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`[Auth] ${label} timed out after ${ms}ms`)), ms);
    });
    try {
      return await Promise.race([promise, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Restore the cached token, or quietly ask Google for a new one. Never shows a popup. */
  private async silentCheck() {
    this.isInitializing.set(true);
    try {
      const stored = await this.storage.getMany<GoogleTokenStorageShape>(TOKEN_STORAGE_KEYS, 'session');
      const data = stored.googleAuthCache || {
        googleToken: stored.googleToken,
        googleTokenExpiry: stored.googleTokenExpiry,
      };

      if (data.googleToken && data.googleTokenExpiry && data.googleTokenExpiry > Date.now()) {
        this.cachedToken = data.googleToken;
        this.cachedExpiry = data.googleTokenExpiry;
        this.isConnected.set(true);
        return;
      }

      // Expired or missing (e.g. browser restart or extension reload): refresh quietly.
      await this.refreshSilently(data.googleToken);
      this.isConnected.set(true);
    } catch {
      // Google refused a silent token (signed out or access revoked): user must reconnect.
      this.isConnected.set(false);
    } finally {
      this.isInitializing.set(false);
    }
  }

  /** Show the Google sign-in popup */
  async connect(): Promise<void> {
    await this.storeToken(await this.strategy.requestToken(true));
    this.isConnected.set(true);
  }

  /** Disconnect user and clear token cache */
  async disconnect(): Promise<void> {
    if (this.cachedToken) {
      await this.strategy.clearToken(this.cachedToken);
    }
    this.cachedToken = null;
    this.cachedExpiry = 0;
    await this.clearTokenCache();
    this.isConnected.set(false);
  }

  /** Get a valid token: uses cache, refreshes quietly when expired, never shows a popup. */
  async getToken(): Promise<string> {
    if (this.cachedToken && this.cachedExpiry > Date.now()) return this.cachedToken;
    return this.refreshOrDisconnect(this.cachedToken ?? undefined);
  }

  /**
   * Replace a token the API rejected (HTTP 401) with a fresh one.
   * If another caller already refreshed it, the current token is returned as is.
   */
  async refreshRejectedToken(rejectedToken: string): Promise<string> {
    if (this.cachedToken && this.cachedToken !== rejectedToken && this.cachedExpiry > Date.now()) {
      return this.cachedToken;
    }
    return this.refreshOrDisconnect(rejectedToken);
  }

  private async refreshOrDisconnect(staleToken?: string): Promise<string> {
    try {
      return await this.refreshSilently(staleToken);
    } catch {
      this.isConnected.set(false);
      throw new Error('Session expired. Please reconnect.');
    }
  }

  /** Drop the stale token, then quietly request a new one. Concurrent calls share one request. */
  private refreshSilently(staleToken?: string): Promise<string> {
    this.refreshing ??= (async () => {
      try {
        if (staleToken) await this.strategy.invalidateToken(staleToken);
        const result = await this.withTimeout(
          this.strategy.requestToken(false),
          SILENT_REFRESH_TIMEOUT_MS,
          'refreshToken'
        );
        await this.storeToken(result);
        return result.token;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  private async storeToken({ token, expiresInSec }: AuthToken): Promise<void> {
    const lifetimeMs = expiresInSec ? expiresInSec * 1000 : DEFAULT_TOKEN_LIFETIME_MS;
    this.cachedToken = token;
    this.cachedExpiry = Date.now() + Math.max(lifetimeMs - TOKEN_EXPIRY_MARGIN_MS, 0);

    await this.storage.remove(TOKEN_STORAGE_KEYS, 'local');
    await this.storage.set(
      {
        googleAuthCache: {
          googleToken: token,
          googleTokenExpiry: this.cachedExpiry,
        } satisfies GoogleTokenCache,
      },
      'session'
    );
  }

  private async clearTokenCache(): Promise<void> {
    await this.storage.remove(TOKEN_STORAGE_KEYS, 'session');
    await this.storage.remove(TOKEN_STORAGE_KEYS, 'local');
  }
}
