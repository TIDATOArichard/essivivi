const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";

const STORAGE_ACCESS_KEY = "essivivi_access_token";
const STORAGE_REFRESH_KEY = "essivivi_refresh_token";
const STORAGE_USER_KEY = "essivivi_user_profile";

export function formatFcfa(amount: number): string {
  return `${Math.round(amount).toLocaleString("fr-FR")} FCFA`;
}

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(STORAGE_ACCESS_KEY);
}

export function saveAuthSession(
  accessToken: string,
  refreshToken: string,
  user: unknown
): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_ACCESS_KEY, accessToken);
  window.localStorage.setItem(STORAGE_REFRESH_KEY, refreshToken);
  window.localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(STORAGE_ACCESS_KEY);
  window.localStorage.removeItem(STORAGE_REFRESH_KEY);
  window.localStorage.removeItem(STORAGE_USER_KEY);
}

export function getStoredUser<T>(): T | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401 && typeof window !== "undefined") {
    const refreshToken = window.localStorage.getItem(STORAGE_REFRESH_KEY);
    if (refreshToken && !path.startsWith("/auth/")) {
      const refreshRes = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (refreshRes.ok) {
        const rotated = await refreshRes.json();
        saveAuthSession(
          rotated.access_token,
          rotated.refresh_token,
          rotated.user
        );
        headers.set("Authorization", `Bearer ${rotated.access_token}`);
        const retried = await fetch(`${API_BASE_URL}${path}`, {
          ...options,
          headers,
        });
        if (retried.ok) {
          return (await retried.json()) as T;
        }
      }
    }
  }

  if (!res.ok) {
    let message = `Erreur HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (typeof errBody.detail === "string") {
        message = errBody.detail;
      } else if (Array.isArray(errBody.detail) && errBody.detail[0]?.msg) {
        message = errBody.detail[0].msg;
      }
    } catch {
      // keep fallback message
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}
