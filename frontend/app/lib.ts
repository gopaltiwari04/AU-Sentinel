export type Row = Record<string, any>;
export const money = (n: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(n / 100);
export const compact = (n: number) =>
  n >= 1e7 ? "₹" + (n / 1e7).toFixed(2) + " L" : money(n);
export const acct = (n: number) => "A" + String(n).padStart(5, "0");
export const caseId = (n: number) => "CASE-" + String(n).padStart(4, "0");
export const stamp = (ts: number) =>
  new Date(ts * 1000).toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export async function api(path: string, body?: unknown) {
  const res = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Sentinel-Client": "console",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    let error = await res.json().catch(() => ({}));
    throw new Error(
      typeof error.detail === "string"
        ? error.detail
        : "Request failed (" + res.status + ")",
    );
  }
  return res.json();
}
