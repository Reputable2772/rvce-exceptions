/**
 * Manages stable per-operation idempotency keys so retrying the exact same
 * decision or execution attempt reuses the same key and never duplicates
 * state-changing operations.
 */
export class IdempotencyKeyStore {
  private readonly keys = new Map<string, string>();

  getOrCreate(scopeKey: string): string {
    const existing = this.keys.get(scopeKey);
    if (existing) return existing;

    const randomPart =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10);
    const created = `${scopeKey}-${randomPart}`;
    this.keys.set(scopeKey, created);
    return created;
  }

  clear(scopeKey: string): void {
    this.keys.delete(scopeKey);
  }

  resetAll(): void {
    this.keys.clear();
  }
}

export const idempotencyStore = new IdempotencyKeyStore();
