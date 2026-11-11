import { Injector, runInInjectionContext } from '@angular/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChromeStorageService } from '../../infrastructure/chrome/chrome-storage.service';
import type { AuthToken } from './auth/auth.strategy';

const strategy = vi.hoisted(() => ({
  requestToken: vi.fn<(interactive: boolean) => Promise<AuthToken>>(),
  invalidateToken: vi.fn<(token: string) => Promise<void>>(),
  clearToken: vi.fn<(token: string) => Promise<void>>(),
}));

vi.mock('../../infrastructure/chrome/chrome-auth.strategy', () => ({
  ChromeAuthStrategy: class {
    requestToken = strategy.requestToken;
    invalidateToken = strategy.invalidateToken;
    clearToken = strategy.clearToken;
  },
}));
vi.mock('./auth/web-flow-auth.strategy', () => ({ WebFlowAuthStrategy: class {} }));

import { Auth } from './auth';

class FakeStorage {
  session = new Map<string, unknown>();

  getMany(keys: string[]): Promise<Record<string, unknown>> {
    return Promise.resolve(
      Object.fromEntries(keys.filter((k) => this.session.has(k)).map((k) => [k, this.session.get(k)]))
    );
  }
  set(items: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(items)) this.session.set(k, v);
    return Promise.resolve();
  }
  remove(keys: string[], area: string): Promise<void> {
    if (area === 'session') keys.forEach((k) => this.session.delete(k));
    return Promise.resolve();
  }
}

async function createAuth(storage = new FakeStorage()): Promise<{ auth: Auth; storage: FakeStorage }> {
  const injector = Injector.create({
    providers: [{ provide: ChromeStorageService, useValue: storage }],
  });
  const auth = runInInjectionContext(injector, () => new Auth());
  await vi.waitFor(() => expect(auth.isInitializing()).toBe(false));
  return { auth, storage };
}

function cacheEntry(token: string, expiresInMs: number) {
  return { googleAuthCache: { googleToken: token, googleTokenExpiry: Date.now() + expiresInMs } };
}

describe('Auth', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/130.0 Safari/537.36' });
    strategy.requestToken.mockReset();
    strategy.invalidateToken.mockReset().mockResolvedValue();
    strategy.clearToken.mockReset().mockResolvedValue();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stays connected from a valid cached token without calling Google', async () => {
    const storage = new FakeStorage();
    storage.session = new Map(Object.entries(cacheEntry('cached', 10 * 60_000)));

    const { auth } = await createAuth(storage);

    expect(auth.isConnected()).toBe(true);
    expect(strategy.requestToken).not.toHaveBeenCalled();
    expect(await auth.getToken()).toBe('cached');
  });

  it('refreshes silently when the cached token expired instead of asking to reconnect', async () => {
    const storage = new FakeStorage();
    storage.session = new Map(Object.entries(cacheEntry('old', -1000)));
    strategy.requestToken.mockResolvedValue({ token: 'fresh', expiresInSec: 3600 });

    const { auth } = await createAuth(storage);

    expect(auth.isConnected()).toBe(true);
    expect(strategy.invalidateToken).toHaveBeenCalledWith('old');
    expect(strategy.requestToken).toHaveBeenCalledWith(false);
    expect(await auth.getToken()).toBe('fresh');
  });

  it('refreshes silently when nothing is cached (browser restart)', async () => {
    strategy.requestToken.mockResolvedValue({ token: 'fresh' });

    const { auth } = await createAuth();

    expect(auth.isConnected()).toBe(true);
    expect(strategy.invalidateToken).not.toHaveBeenCalled();
  });

  it('asks the user to reconnect only when the silent refresh is refused', async () => {
    strategy.requestToken.mockRejectedValue('The user is not signed in.');

    const { auth } = await createAuth();

    expect(auth.isConnected()).toBe(false);
    await expect(auth.getToken()).rejects.toThrow('Session expired. Please reconnect.');
  });

  it('shares one silent request between concurrent callers', async () => {
    strategy.requestToken.mockRejectedValueOnce('not signed in');
    const { auth } = await createAuth();
    strategy.requestToken.mockClear();
    strategy.requestToken.mockResolvedValue({ token: 'fresh', expiresInSec: 3600 });

    const tokens = await Promise.all([auth.getToken(), auth.getToken(), auth.getToken()]);

    expect(tokens).toEqual(['fresh', 'fresh', 'fresh']);
    expect(strategy.requestToken).toHaveBeenCalledTimes(1);
  });

  it('replaces a token the API rejected, and reuses a newer one another caller fetched', async () => {
    const storage = new FakeStorage();
    storage.session = new Map(Object.entries(cacheEntry('rejected', 10 * 60_000)));
    const { auth } = await createAuth(storage);
    strategy.requestToken.mockResolvedValue({ token: 'fresh', expiresInSec: 3600 });

    expect(await auth.refreshRejectedToken('rejected')).toBe('fresh');
    expect(strategy.invalidateToken).toHaveBeenCalledWith('rejected');

    strategy.requestToken.mockClear();
    expect(await auth.refreshRejectedToken('rejected')).toBe('fresh');
    expect(strategy.requestToken).not.toHaveBeenCalled();
  });

  it('revokes the token and forgets it on disconnect', async () => {
    const storage = new FakeStorage();
    storage.session = new Map(Object.entries(cacheEntry('cached', 10 * 60_000)));
    const { auth } = await createAuth(storage);

    await auth.disconnect();

    expect(strategy.clearToken).toHaveBeenCalledWith('cached');
    expect(auth.isConnected()).toBe(false);
    expect(storage.session.size).toBe(0);
  });
});
