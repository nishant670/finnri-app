/** Generate a key when the user starts a new write, then keep it for retries. */
export const newIdempotencyKey = (operation: string): string => {
  const random =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${operation}-${random}`;
};

/** Refresh after the server confirms that this attempt already saved a row. */
export const refreshAfterMoneyWriteConflict = async (
  error: unknown,
  refresh: () => Promise<void>,
): Promise<string | undefined> => {
  if (!(error instanceof Error) || !('status' in error) || error.status !== 409 || !('code' in error)) {
    return;
  }

  let message: string;
  switch (error.code) {
    case 'idempotency_key_reused':
      message = 'This was already saved. Check the latest details.';
      break;
    case 'idempotency_key_deleted':
      message = 'This was already saved, then deleted.';
      break;
    default:
      return;
  }
  await refresh();
  return message;
};
