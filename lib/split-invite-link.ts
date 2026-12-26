/**
 * How long a split group's invite link works, in the words people read. The
 * server sets the time itself (`splitInviteLifetime` in finnri-api): 72 hours
 * from each share, so sharing again always gives a link with its full 3 days.
 */
export const INVITE_LINK_LIFETIME = '3 days';

/**
 * Whether an invite was refused because its link ran out, not because it is
 * wrong. Read off the code alone: `lib/splits` throws its own error class, not
 * `ApiError`.
 */
export const isInviteLinkExpired = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'split_group_invite_expired';

/** What the share sheet sends with a group's link. The person joining needs the
 *  limit more than the person sharing, and the link stays last to stay tappable. */
export const groupLinkMessage = (groupName: string, url: string) =>
  `Join ${groupName} on Finnri to track shared expenses together. The link works for ${INVITE_LINK_LIFETIME}: ${url}`;
