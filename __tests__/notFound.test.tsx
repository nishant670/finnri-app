import { fireEvent, render } from '@testing-library/react-native';

import NotFoundScreen from '@/app/+not-found';

const mockRouter = { canGoBack: jest.fn(), back: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

describe('a link to a page that does not exist', () => {
  beforeEach(() => jest.clearAllMocks());

  it('goes back to where the person was', async () => {
    mockRouter.canGoBack.mockReturnValue(true);
    const { getByText } = await render(<NotFoundScreen />);
    await fireEvent.press(getByText('Go back'));
    expect(mockRouter.back).toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('opens Home when there is nothing behind it', async () => {
    mockRouter.canGoBack.mockReturnValue(false);
    const { getByText } = await render(<NotFoundScreen />);
    await fireEvent.press(getByText('Go back'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});
