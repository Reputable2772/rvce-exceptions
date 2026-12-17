/**
 * Formats a numeric USD amount consistently for enterprise financial display.
 */
export function formatUsd(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return "—";
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/**
 * Formats a quantity with explicit units (e.g., "1,000 boxes").
 */
export function formatQuantity(qty: number | null | undefined, unit = "boxes"): string {
  if (qty === null || qty === undefined || Number.isNaN(qty)) {
    return "—";
  }
  return `${new Intl.NumberFormat("en-US").format(qty)} ${unit}`;
}

/**
 * Formats an ISO timestamp into a concise, readable local/UTC string.
 */
export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(parsed);
}
