import { fireEvent, render } from '@testing-library/react-native';

import { UpdateCard } from '@/components/home/UpdateCard';
import { useAppUpdateStore } from '@/lib/app-update';
import type { WhatsNewRelease } from '@/lib/whats-new/releases';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: jest.fn() }),
}));

afterEach(() => {
  jest.clearAllMocks();
  useAppUpdateStore.setState({ offer: { kind: 'none' }, download: { phase: 'idle' } });
});

const notes: WhatsNewRelease = {
  versionCode: 15,
  versionName: '1.3',
  month: '2026-11',
  headline: 'Speak your day.',
  items: [{ kind: 'new', title: 'Speak your day' }],
};

describe('UpdateCard', () => {
  it('opens the notes of the build on offer, not this build’s', async () => {
    useAppUpdateStore.setState({ offer: { kind: 'card', versionCode: 15, release: notes } });
    const screen = await render(<UpdateCard />);
    expect(screen.getByText('Finnri 1.3 is ready')).toBeTruthy();
    fireEvent.press(screen.getByText('What’s new'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/whats-new', params: { version: '15' } });
  });

  it('has no What’s new when the build on offer has no notes', async () => {
    useAppUpdateStore.setState({ offer: { kind: 'card', versionCode: 15, release: null } });
    const screen = await render(<UpdateCard />);
    expect(screen.getByText('A new Finnri is ready')).toBeTruthy();
    expect(screen.queryByText('What’s new')).toBeNull();
    expect(screen.getByText('Update')).toBeTruthy();
  });

  it('keeps What’s new off while a note-less build downloads', async () => {
    useAppUpdateStore.setState({
      offer: { kind: 'card', versionCode: 15, release: null },
      download: { phase: 'downloading', progress: 0.69 },
    });
    const screen = await render(<UpdateCard />);
    expect(screen.getByText('Downloading a new Finnri')).toBeTruthy();
    expect(screen.queryByText('What’s new')).toBeNull();
  });

  it('keeps What’s new off once a note-less build is downloaded', async () => {
    useAppUpdateStore.setState({
      offer: { kind: 'card', versionCode: 15, release: null },
      download: { phase: 'downloaded' },
    });
    const screen = await render(<UpdateCard />);
    expect(screen.getByText('A new Finnri is downloaded')).toBeTruthy();
    expect(screen.queryByText('What’s new')).toBeNull();
    expect(screen.getByText('Restart')).toBeTruthy();
  });
});
