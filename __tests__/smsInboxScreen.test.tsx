/**
 * B7 route C: bank texts pasted into the inbox are kept or ignored one by one,
 * each reaches the ledger once, and the text itself never leaves the phone
 * unless the person asks for a paid AI read of it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, within } from '@testing-library/react-native';
import React from 'react';
import { AppState, Linking, View } from 'react-native';

import SmsInboxScreen from '@/app/sms-inbox';
import { unlockApp, useAppRelock } from '@/lib/app-relock';
import { countWaiting, loadInbox } from '@/lib/sms-inbox';

import { createFakeLedger } from '../test-support/fakeLedger';

const mockRouter = { back: jest.fn(), push: jest.fn() };
let mockParams: { from?: string } = {};
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
}));

const mockTrack = jest.fn();
jest.mock('@/lib/analytics', () => ({
  ...jest.requireActual('@/lib/analytics'),
  track: (...args: unknown[]) => mockTrack(...args),
}));
/** The SMS inbox events sent, as "name" or "name:label". */
const tracked = () =>
  mockTrack.mock.calls
    .filter(([name]) => String(name).startsWith('sms_'))
    .map(([name, label]) => (label ? `${name}:${label}` : String(name)));
jest.mock('@/hooks/use-auth-store', () => ({
  useAuthStore: () => ({ token: 'test-token', user: { uuid: 'u1' } }),
}));

const mockDialog = {
  confirm: jest.fn(async (_options: unknown) => true),
  alert: jest.fn(async (_options: unknown) => undefined),
};
jest.mock('@/components/ui/AppDialogProvider', () => ({ useAppDialog: () => mockDialog }));

jest.mock('@/hooks/use-motion', () => ({
  useMotion: () => ({
    reduced: true,
    duration: () => 0,
    exitDuration: () => 0,
    stagger: () => 0,
    reflow: () => undefined,
    rowEntering: () => undefined,
    springTo: (value: number) => value,
  }),
}));

/** An edit made in the review sheet before Save, or null for none. */
let mockFormEdit: Record<string, unknown> | null = null;
/** The review sheet, reduced to "Save what it was opened with" (plus `mockFormEdit`). */
jest.mock('@/components/transactions/TransactionFormModal', () => {
  const rn = jest.requireActual('react-native');
  const react = jest.requireActual('react');
  return {
    TransactionFormModal: ({ visible, initialData, onSave }: any) =>
      visible
        ? react.createElement(
            rn.Pressable,
            {
              testID: 'form-save',
              onPress: () =>
                onSave(mockFormEdit ? { ...initialData, ...mockFormEdit } : initialData).catch(
                  () => undefined
                ),
            },
            react.createElement(rn.Text, null, `form ${initialData.title} ${initialData.amount}`)
          )
        : null,
  };
});

/** A text shared to Finnri, waiting on the native side (`lib/shared-text`). */
let mockShared: string | null = null;
jest.mock('@/lib/shared-text', () => ({
  dropSharedText: () => {
    mockShared = null;
  },
  takeSharedText: () => {
    const text = mockShared;
    mockShared = null;
    return text;
  },
}));

/** What the screen listens to for "back to the front". */
let appStateListeners: ((state: string) => void)[] = [];
jest.spyOn(AppState, 'addEventListener').mockImplementation(((
  _type: string,
  listener: (state: string) => void
) => {
  appStateListeners.push(listener);
  return {
    remove: () => {
      appStateListeners = appStateListeners.filter((l) => l !== listener);
    },
  };
}) as never);

/** Links delivered to the running app (a share's `<package>://sms-inbox`). */
let linkListeners: ((event: { url: string }) => void)[] = [];
jest.spyOn(Linking, 'addEventListener').mockImplementation(((
  _type: string,
  listener: (event: { url: string }) => void
) => {
  linkListeners.push(listener);
  return {
    remove: () => {
      linkListeners = linkListeners.filter((l) => l !== listener);
    },
  };
}) as never);

const ledger = createFakeLedger();

const SWIGGY =
  'Sent Rs.250.00 From HDFC Bank A/C *1234 To SWIGGY On 10/12/26 Ref 634512345678 Not You? Call 18002586161';
const RAPIDO =
  'Dear UPI user A/C X4321 debited by 120.0 on date 09Dec26 trf to RAPIDO Refno 634500011122. If not u? call 1800111109. -SBI';

const settle = async (ms = 200) => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

type UI = Awaited<ReturnType<typeof render>>;

const open = async (): Promise<UI> => {
  const ui = await render(<SmsInboxScreen />);
  await settle();
  return ui;
};

const paste = async (ui: Pick<UI, 'getByLabelText' | 'getByText'>, text: string) => {
  await fireEvent.changeText(ui.getByLabelText('Bank texts'), text);
  await fireEvent.press(ui.getByText('Read texts'));
  await settle();
};

const postedText = () => JSON.stringify(ledger.posts);

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['Date', 'performance'] });
  await AsyncStorage.clear();
  ledger.reset();
  global.fetch = ledger.fetch as unknown as typeof fetch;
  mockDialog.confirm.mockReset().mockResolvedValue(true);
  mockDialog.alert.mockClear();
  mockShared = null;
  mockParams = {};
  mockFormEdit = null;
  mockTrack.mockClear();
  appStateListeners = [];
  linkListeners = [];
  unlockApp();
});

afterEach(() => {
  jest.useRealTimers();
});

jest.setTimeout(30000);

describe('bank text inbox', () => {
  it('reads a paste on the phone, says what it skipped, and keeps rows across a restart', async () => {
    const ui = await open();
    await paste(ui, `${SWIGGY}\n\n${RAPIDO}\n\n482913 is your OTP. Do not share it.`);
    expect(ui.getByText('Swiggy')).toBeTruthy();
    expect(ui.getByText('Rapido')).toBeTruthy();
    expect(ui.getByText('Added 2 to review · skipped 1: a one-time code')).toBeTruthy();
    // Reading costs nothing and sends nothing.
    expect(ledger.posts).toHaveLength(0);

    await ui.unmount();
    const again = await open();
    expect(again.getByText('Swiggy')).toBeTruthy();
    await paste(again, SWIGGY);
    expect(again.getByText('1 already here')).toBeTruthy();
  });

  it('ignores a row for good', async () => {
    const ui = await open();
    await paste(ui, `${SWIGGY}\n\n${RAPIDO}`);
    await fireEvent.press(ui.getAllByText('Ignore')[0]);
    await settle();
    expect(ui.queryByText('Swiggy')).toBeNull();
    await paste(ui, SWIGGY);
    expect(ui.queryByText('Swiggy')).toBeNull();
    expect(ledger.posts).toHaveLength(0);
  });

  it('keeps one through the shared form, without the text', async () => {
    const ui = await open();
    await paste(ui, SWIGGY);
    await fireEvent.press(ui.getByText('Keep'));
    await settle();
    expect(ui.getByText('form Swiggy 250.00')).toBeTruthy();
    await fireEvent.press(ui.getByTestId('form-save'));
    await settle();

    expect(ledger.amounts('expense')).toEqual([250]);
    expect(ui.queryByText('Swiggy')).toBeNull();
    expect(await countWaiting('u1')).toBe(0);
    expect(postedText()).not.toContain('634512345678');
    expect(postedText()).not.toContain('Not You');
    expect(ledger.posts[0].payload).toMatchObject({ notes: 'From a bank text' });
  });

  it('keeps all, once each, even when an answer is lost', async () => {
    const ui = await open();
    await paste(ui, `${SWIGGY}\n\n${RAPIDO}`);
    ledger.next('ok', 'lost-response');
    await fireEvent.press(ui.getByText('Keep all 2'));
    await settle(500);
    // The lost one stays, marked, and can't be ignored away.
    expect(ui.getByText(/May be saved already/)).toBeTruthy();

    await fireEvent.press(ui.getByText('Keep all 1'));
    await settle(500);
    expect(ledger.amounts('expense').sort()).toEqual([120, 250]);
    expect((await loadInbox('u1')).items).toHaveLength(0);
    expect(postedText()).not.toContain('Refno');
  });

  it('Keep all leaves a text with no date for the person to open', async () => {
    const ui = await open();
    const UNDATED = 'Rs.300.00 debited from A/c XX1234 to ZOMATO UPI Ref 634512345681 -HDFC Bank';
    await paste(ui, `${SWIGGY}\n\n${UNDATED}`);
    expect(ui.getByText('The text has no date: open it to set one.')).toBeTruthy();
    await fireEvent.press(ui.getByText('Keep all 1'));
    await settle(500);
    expect(ledger.amounts('expense')).toEqual([250]);
    expect(ui.getByText('Zomato')).toBeTruthy();
  });

  it('after a clear, keeping the same text again saves it again', async () => {
    const ui = await open();
    const keepSwiggy = async () => {
      await paste(ui, `${SWIGGY}\n\n${RAPIDO}`);
      await fireEvent.press(ui.getAllByText('Keep')[0]);
      await settle();
      await fireEvent.press(ui.getByTestId('form-save'));
      await settle();
    };
    await keepSwiggy();
    await fireEvent.press(ui.getByText('Clear the inbox from this phone'));
    await settle();
    await keepSwiggy();
    expect(ledger.amounts('expense')).toEqual([250, 250]);
    const keys = ledger.posts.map((post) => post.key);
    expect(new Set(keys).size).toBe(2);
  });

  it('a text shared to Finnri lands on open exactly as if pasted, once', async () => {
    mockShared = `${SWIGGY}\n\n482913 is your OTP. Do not share it.`;
    const ui = await open();
    expect(ui.getByText('Swiggy')).toBeTruthy();
    expect(ui.getByText('Added 1 to review · skipped 1: a one-time code')).toBeTruthy();
    expect(ledger.posts).toHaveLength(0);

    await ui.unmount();
    const again = await open();
    expect(again.getAllByText('Swiggy')).toHaveLength(1);
    expect(again.queryByText(/Added/)).toBeNull();
  });

  it('a share while the inbox is open is added when the app comes back to the front', async () => {
    const ui = await open();
    expect(ui.queryByText('Rapido')).toBeNull();

    mockShared = RAPIDO;
    await act(async () => {
      appStateListeners.forEach((listener) => listener('background'));
    });
    expect(ui.queryByText('Rapido')).toBeNull();
    await act(async () => {
      appStateListeners.forEach((listener) => listener('active'));
    });
    await settle();
    expect(ui.getByText('Rapido')).toBeTruthy();
    expect(ui.getByText('Added 1 to review')).toBeTruthy();
    expect((await loadInbox('u1')).items).toHaveLength(1);
    expect(ledger.posts).toHaveLength(0);
  });

  it('in split screen (never leaving the front), the share link alone brings the text in', async () => {
    const ui = await open();
    mockShared = RAPIDO;
    await act(async () => {
      linkListeners.forEach((listener) => listener({ url: 'com.finnri.app://invites' }));
    });
    expect(ui.queryByText('Rapido')).toBeNull();
    await act(async () => {
      linkListeners.forEach((listener) => listener({ url: 'com.finnri.app.preview://sms-inbox' }));
    });
    await settle();
    expect(ui.getByText('Rapido')).toBeTruthy();
    expect((await loadInbox('u1')).items).toHaveLength(1);
  });

  it('a share that arrives while the app lock is back up waits for the PIN', async () => {
    const ui = await open();
    mockShared = RAPIDO;
    // Back from an hour away: the PIN is over the inbox.
    await act(async () => {
      useAppRelock.setState({ locked: true });
      appStateListeners.forEach((listener) => listener('active'));
      linkListeners.forEach((listener) => listener({ url: 'com.finnri.app://sms-inbox' }));
    });
    await settle();
    expect(ui.queryByText('Rapido')).toBeNull();
    expect(mockShared).toBe(RAPIDO);
    expect((await loadInbox('u1')).items).toHaveLength(0);

    await act(async () => {
      unlockApp();
    });
    await settle();
    expect(ui.getAllByText('Rapido')).toHaveLength(1);
    expect(mockShared).toBeNull();
    expect((await loadInbox('u1')).items).toHaveLength(1);
  });

  it('a text shared before the inbox opens under the lock is not read until unlocked', async () => {
    mockShared = RAPIDO;
    useAppRelock.setState({ locked: true });
    const ui = await open();
    expect(ui.queryByText('Rapido')).toBeNull();
    await act(async () => {
      unlockApp();
    });
    await settle();
    expect(ui.getByText('Rapido')).toBeTruthy();
  });

  it('two inbox screens on the stack share one inbox: the one below never writes back a stale copy', async () => {
    const Stack = ({ second }: { second: boolean }) => (
      <>
        <View key="below" testID="below">
          <SmsInboxScreen />
        </View>
        {second ? (
          <View key="above" testID="above">
            <SmsInboxScreen />
          </View>
        ) : null}
      </>
    );
    const ui = await render(<Stack second={false} />);
    await settle();
    const below = () => within(ui.getByTestId('below'));
    await paste(below(), `${SWIGGY}\n\n${RAPIDO}`);

    // A share pushed a second inbox screen over the first.
    await ui.rerender(<Stack second />);
    await settle();
    const above = within(ui.getByTestId('above'));
    expect(above.getByText('Swiggy')).toBeTruthy();
    await fireEvent.press(above.getAllByText('Ignore')[0]);
    await settle();
    expect(above.queryByText('Swiggy')).toBeNull();
    await ui.rerender(<Stack second={false} />);
    await settle();

    // Back on the first: it shows the change, and its next write keeps it.
    expect(below().queryByText('Swiggy')).toBeNull();
    const ZOMATO = 'Rs.300.00 debited from A/c XX1234 on 09-12-26 to ZOMATO UPI Ref 634512345681';
    await paste(below(), ZOMATO);
    const stored = await loadInbox('u1');
    expect(stored.items.map((item) => item.reading?.merchant).sort()).toEqual(['Rapido', 'Zomato']);
    expect(Object.values(stored.done).map((done) => done.how)).toEqual(['ignored']);
    await paste(below(), SWIGGY);
    expect(below().queryByText('Swiggy')).toBeNull();
  });
});

// HALF-2 (B7-REST): whether paste/share is used, and what happens to drafts.
// One event per action, a single-word label, never the text.
describe('bank text inbox product events', () => {
  it('opened from a known place, once, with where from', async () => {
    mockParams = { from: 'settings' };
    const ui = await open();
    await paste(ui, SWIGGY);
    expect(tracked().filter((event) => event.startsWith('sms_inbox_opened'))).toEqual([
      'sms_inbox_opened:settings',
    ]);
  });

  it('a link-opened share counts as opened from a share; a plain open has no label', async () => {
    mockShared = SWIGGY;
    const shared = await open();
    expect(tracked()).toEqual(['sms_texts_added:share', 'sms_inbox_opened:share']);
    await shared.unmount();

    mockTrack.mockClear();
    mockParams = { from: 'somewhere-else' };
    await open();
    expect(tracked()).toEqual(['sms_inbox_opened']);
  });

  it('one event per paste, however many texts it holds', async () => {
    const ui = await open();
    mockTrack.mockClear();
    await paste(ui, `${SWIGGY}\n\n${RAPIDO}`);
    expect(tracked()).toEqual(['sms_texts_added:paste']);
  });

  it('keep one, keep all and ignore each say so once', async () => {
    const ui = await open();
    await paste(ui, `${SWIGGY}\n\n${RAPIDO}`);
    mockTrack.mockClear();

    await fireEvent.press(ui.getAllByText('Ignore')[1]);
    await settle();
    expect(tracked()).toEqual(['sms_draft_ignored']);

    mockTrack.mockClear();
    await fireEvent.press(ui.getByText('Keep'));
    await settle();
    await fireEvent.press(ui.getByTestId('form-save'));
    await settle();
    expect(tracked()).toEqual(['sms_draft_kept:one']);

    await paste(
      ui,
      'Sent Rs.99.00 From HDFC Bank A/C *1234 To ZEPTO On 11/12/26 Ref 634512345699 Not You? Call 18002586161'
    );
    mockTrack.mockClear();
    await fireEvent.press(ui.getByText('Keep all 1'));
    await settle(500);
    expect(tracked()).toEqual(['sms_draft_kept:all']);
    // Nothing from the texts went into an event.
    expect(JSON.stringify(mockTrack.mock.calls)).not.toMatch(/swiggy|rapido|zepto|250|120|99/i);
  });

  it('a keep that only finishes an earlier send is not counted again', async () => {
    // A server that can't cancel a key: the earlier send is finished as it
    // was first sent ('finished'), and this keep sends nothing of its own.
    ledger.setCanCancel(false);
    const ui = await open();
    await paste(ui, SWIGGY);
    ledger.next('lost-response');
    await fireEvent.press(ui.getByText('Keep all 1'));
    await settle(500);
    expect(ui.getByText(/May be saved already/)).toBeTruthy();
    mockTrack.mockClear();
    mockDialog.alert.mockClear();

    // Edited before saving: a different request, so the earlier send is
    // finished first and this one is not sent.
    mockFormEdit = { title: 'Swiggy dinner' };
    await fireEvent.press(ui.getByText('Keep'));
    await settle();
    await fireEvent.press(ui.getByTestId('form-save'));
    await settle(500);
    expect(mockDialog.alert).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Earlier save finished' })
    );
    expect(ledger.amounts('expense')).toEqual([250]);
    expect(tracked().filter((event) => event.startsWith('sms_draft_kept'))).toEqual([]);
  });

  it('a share that opens the inbox under the re-lock is labelled once the PIN is in', async () => {
    mockShared = SWIGGY;
    useAppRelock.setState({ locked: true, backgroundedAt: null });
    const ui = await open();
    expect(ui.queryByText('Swiggy')).toBeNull();
    expect(tracked()).toEqual([]);

    await act(async () => {
      unlockApp();
    });
    await settle();
    expect(ui.getByText('Swiggy')).toBeTruthy();
    expect(tracked()).toEqual(['sms_texts_added:share', 'sms_inbox_opened:share']);
  });

  it('a save that fails is not counted as kept', async () => {
    const ui = await open();
    await paste(ui, SWIGGY);
    mockTrack.mockClear();
    ledger.next('invalid');
    await fireEvent.press(ui.getByText('Keep all 1'));
    await settle(500);
    expect(tracked()).not.toContain('sms_draft_kept:all');
  });
});
