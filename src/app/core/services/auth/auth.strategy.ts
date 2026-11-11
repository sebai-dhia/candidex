export interface AuthToken {
  token: string;
  /** Lifetime reported by the provider, in seconds. Absent when the provider does not report it. */
  expiresInSec?: number;
}

export interface AuthStrategy {
  /**
   * Request an OAuth token.
   * @param interactive If true, prompts the user to log in if necessary. If false, fails silently.
   */
  requestToken(interactive: boolean): Promise<AuthToken>;

  /**
   * Drop a token that is expired or was rejected, so the next request returns a fresh one.
   * Does not sign the user out.
   * @param token The token to drop.
   */
  invalidateToken(token: string): Promise<void>;

  /**
   * Fully revoke the token (used when the user disconnects).
   * @param token The token to revoke.
   */
  clearToken(token: string): Promise<void>;
}
