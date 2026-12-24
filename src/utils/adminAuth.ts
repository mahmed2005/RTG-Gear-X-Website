/**
 * In-memory Admin Bearer Session Store & Request Idempotency Helper
 * Tokens are kept exclusively in JS memory (never in localStorage or sessionStorage).
 */

let memoryAdminToken: string | null = null;
let memoryAdminUsername: string | null = null;

// Clean up any legacy plaintext credentials/flags left from earlier versions
export function purgeLegacyAdminStorage(): void {
  try {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('rtg_admin_user');
      localStorage.removeItem('rtg_admin_pass');
      localStorage.removeItem('rtg_admin_credentials_v4');
      sessionStorage.removeItem('rtg_admin_authenticated');
    }
  } catch {
    // ignore storage access issues
  }
}

export function setAdminSession(token: string | null, username?: string | null): void {
  memoryAdminToken = token;
  if (username !== undefined) {
    memoryAdminUsername = username;
  }
  if (!token) {
    memoryAdminUsername = null;
  }
  purgeLegacyAdminStorage();
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export function getAdminUsername(): string | null {
  return memoryAdminUsername;
}

export function clearAdminSession(): void {
  memoryAdminToken = null;
  memoryAdminUsername = null;
  purgeLegacyAdminStorage();
}

export function getAdminAuthHeaders(): Record<string, string> {
  if (!memoryAdminToken) return {};
  return { Authorization: `Bearer ${memoryAdminToken}` };
}

export function generateIdempotencyKey(action: string): string {
  const rand = typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${action}:${rand}`;
}
