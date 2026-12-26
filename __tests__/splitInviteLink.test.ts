import { ApiError } from '@/lib/api-error';
import { groupLinkMessage, isInviteLinkExpired } from '@/lib/split-invite-link';
import { acceptSplitGroupInvite, fetchSplitGroupInvite } from '@/lib/splits';

const answer = (status: number, body: unknown) => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: false,
    status,
    text: async () => JSON.stringify(body),
  }) as never;
};

const failure = (request: Promise<unknown>) => request.then(() => null, (error: unknown) => error);

describe('an expired invite link', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('is recognised in what the split requests really throw', async () => {
    answer(410, {
      error: 'split_group_invite_expired',
      message: 'This invite link has expired. Ask your friend for a new one.',
    });
    for (const request of [fetchSplitGroupInvite, acceptSplitGroupInvite]) {
      const error = await failure(request('auth-token', 'invite-token'));
      expect(isInviteLinkExpired(error)).toBe(true);
      expect((error as Error).message).toBe(
        'This invite link has expired. Ask your friend for a new one.',
      );
    }
  });

  it('is not confused with a wrong link or a lost connection', async () => {
    answer(404, { error: 'split_group_invite_not_found' });
    expect(isInviteLinkExpired(await failure(fetchSplitGroupInvite('auth-token', 'x')))).toBe(false);
    expect(isInviteLinkExpired(new ApiError('Gone.', 410, 'something_else'))).toBe(false);
    expect(isInviteLinkExpired(new TypeError('Network request failed'))).toBe(false);
    expect(isInviteLinkExpired(null)).toBe(false);
  });
});

it('tells the person joining how long they have, with the link last', () => {
  expect(groupLinkMessage('Goa trip', 'https://finnri.app/invite/split/abc')).toBe(
    'Join Goa trip on Finnri to track shared expenses together. The link works for 3 days: https://finnri.app/invite/split/abc',
  );
});
