export type Profile = { id: number; name: string; email: string; role: "requester" | "approver" };
export type RequestItem = { id: number; item_name: string; quantity: number; unit_cost_cents: number; total_cents: number; status: string; decision_note: string | null; requester?: { id: number; name: string }; events?: { action: string; note: string | null; created_at: string }[]; created_at: string };
let authToken: string | null = null;
export function setApiToken(value: string | null) { authToken = value; }
export function baseUrl() { return (process.env.EXPO_PUBLIC_API_URL || "http://10.0.2.2:8000").trim().replace(/\/$/, ""); }
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body) headers["Content-Type"] = "application/json";
  if (authToken) headers.Authorization = "Bearer " + authToken;
  Object.assign(headers, init.headers || {});
  const response = await fetch(baseUrl() + "/api" + path, { ...init, headers });
  const data = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.message || (response.status === 403 ? "Your account is not allowed to do that." : "Could not reach Forge. Check the server address and try again."));
  return data as T;
}
export function dollars(cents: number) { return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100); }
