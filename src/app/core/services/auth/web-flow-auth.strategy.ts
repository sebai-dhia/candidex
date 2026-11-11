import { CANDIDEX_WEB_FLOW_OAUTH_CLIENT_ID } from '../../config/oauth-clients';
import { AuthStrategy, AuthToken } from './auth.strategy';

/**
 * Strategy for Opera, Edge, Brave, and other Chromium browsers.
 * Uses `chrome.identity.launchWebAuthFlow` to open a standard web login popup,
 * bypassing the need for a browser-level Google profile.
 */
export class WebFlowAuthStrategy implements AuthStrategy {
  private readonly clientId = CANDIDEX_WEB_FLOW_OAUTH_CLIENT_ID;
  private readonly scope = 'https://www.googleapis.com/auth/drive.file';

  requestToken(interactive: boolean): Promise<AuthToken> {
    if (!this.clientId) {
      return Promise.reject(
        new Error('Missing CANDIDEX_WEB_FLOW_OAUTH_CLIENT_ID. Copy .env.example to .env and rebuild.')
      );
    }

    return new Promise((resolve, reject) => {
      // Random value echoed back by Google; rejects responses we did not ask for.
      const state = crypto.randomUUID();
      const query = new URLSearchParams({
        client_id: this.clientId,
        response_type: 'token',
        redirect_uri: chrome.identity.getRedirectURL(),
        scope: this.scope,
        state,
        // Interactive: let the user pick an account. Silent: fail instead of showing UI.
        prompt: interactive ? 'select_account' : 'none',
      });

      chrome.identity.launchWebAuthFlow(
        { url: `https://accounts.google.com/o/oauth2/v2/auth?${query}`, interactive },
        (responseUrl) => {
          if (chrome.runtime.lastError || !responseUrl) {
            reject(chrome.runtime.lastError?.message || 'Authentication failed or was cancelled');
            return;
          }

          // The token is in the URL hash (e.g. #access_token=xyz&token_type=Bearer&expires_in=3599)
          const params = new URLSearchParams(new URL(responseUrl).hash.substring(1));
          if (params.get('state') !== state) {
            reject('Unexpected response from Google sign-in');
            return;
          }

          const token = params.get('access_token');
          if (!token) {
            reject(params.get('error') ?? 'No access token found in Google response');
            return;
          }

          const expiresInSec = Number(params.get('expires_in'));
          resolve({ token, expiresInSec: expiresInSec > 0 ? expiresInSec : undefined });
        }
      );
    });
  }

  /** Tokens from this flow are not cached by the browser, so there is nothing to drop. */
  async invalidateToken(): Promise<void> {}

  async clearToken(token: string): Promise<void> {
    try {
      // Token goes in the body, not the URL, so it never lands in logs or history.
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      });
    } catch (e) {
      console.warn('Failed to revoke token:', e);
    }
  }
}
