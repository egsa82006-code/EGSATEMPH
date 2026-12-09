import type { UserRole } from '../types/inventory';

let activeToken: string | null = null;
let activeRole: UserRole | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setAppSession(token: string, role: UserRole): void {
  activeToken = token;
  activeRole = role;
}

export function clearAppSession(): void {
  activeToken = null;
  activeRole = null;
}

export function getAppSessionRole(): UserRole | null {
  return activeRole;
}

export function getAppAuthHeaders(): Record<string, string> {
  return activeToken ? { Authorization: `Bearer ${activeToken}` } : {};
}

export function setOnUnauthorized(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }
  const response = await fetch(input, { ...init, headers });
  if (response.status === 401 && activeToken && unauthorizedHandler) {
    unauthorizedHandler();
  }
  return response;
}
