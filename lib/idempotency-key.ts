/** Generate a key when the user starts a new write, then keep it for retries. */
export const newIdempotencyKey = (operation: string): string => {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${operation}-${random}`;
};
