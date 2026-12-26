import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { resetAffordCheck } from '@/hooks/use-afford-store';
import { resetDismissedPaywalls } from '@/hooks/use-entitlement-gate';
import { createAuthStorage } from '@/lib/auth-storage';
import { dropLaunchHandoff } from '@/lib/launch-handoff';
import { dropSharedText } from '@/lib/shared-text';
import { resetSessionPopups } from '@/lib/session-popups';
import { resetDeferredSplitInvites } from '@/lib/split-invite-deferrals';

export type User = {
  uuid: string;
  is_guest: boolean;
  username: string;
  email?: string;
  phone?: string;
  profile_photo_uri?: string;
  biometrics_enabled?: boolean;
  has_pin?: boolean;
  stealth_mode?: boolean;
  /** Where friends pay this person back (B5); empty or absent when unset. */
  upi_id?: string;
  /** The first-week cards and pushes are switched off (B3). */
  first_week_off?: boolean;
};

type AuthState = {
  user: User | null;
  token: string | null;
  setAuth: (user: User, token: string) => void;
  updateUser: (updates: Partial<User>) => void;
  clearAuth: () => void;
};

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      setAuth: (user, token) =>
        set((state) => {
          // A purchase check belongs to the account it was run for.
          if (state.user?.uuid !== user.uuid) resetAffordCheck();
          return { user, token };
        }),
      updateUser: (updates) =>
        set((state) => ({
          user: state.user ? { ...state.user, ...updates } : null,
        })),
      clearAuth: () => {
        // A dismissed paywall must not follow one account into the next, and
        // neither must a "check later" on somebody else's group invite, or a
        // widget recording still waiting to be read (a paid read), or a bank
        // text shared to Finnri and not yet in an inbox.
        resetDismissedPaywalls();
        void resetDeferredSplitInvites();
        resetSessionPopups();
        dropLaunchHandoff();
        dropSharedText();
        resetAffordCheck();
        set({ user: null, token: null });
      },
    }),
    {
      name: 'auth-storage',
      // The session token in the phone's encrypted storage, the profile beside it.
      storage: createAuthStorage<AuthState>(),
    }
  )
);
