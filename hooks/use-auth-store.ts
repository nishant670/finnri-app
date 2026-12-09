import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { resetDismissedPaywalls } from '@/hooks/use-entitlement-gate';
import { dropLaunchHandoff } from '@/lib/launch-handoff';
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
      setAuth: (user, token) => set({ user, token }),
      updateUser: (updates) =>
        set((state) => ({
          user: state.user ? { ...state.user, ...updates } : null,
        })),
      clearAuth: () => {
        // A dismissed paywall must not follow one account into the next, and
        // neither must a "check later" on somebody else's group invite, or a
        // widget recording still waiting to be read (a paid read).
        resetDismissedPaywalls();
        resetDeferredSplitInvites();
        dropLaunchHandoff();
        set({ user: null, token: null });
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => AsyncStorage),
    }
  )
);
