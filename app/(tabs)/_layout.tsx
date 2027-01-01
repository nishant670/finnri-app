import { Tabs } from 'expo-router';
import React from 'react';

import { FloatingTabBar } from '@/components/FloatingTabBar';
import { SplitInvitePrompt } from '@/components/split/SplitInvitePrompt';

export default function TabLayout() {
  return (
    <>
    {/*
      * Mounted here rather than at the root so an invite can only interrupt
      * somebody already inside the app — never over the lock screen, auth, or
      * onboarding.
      */}
    <SplitInvitePrompt />
    <Tabs
      /*
       * Home is where Back goes, and where a cold launch starts.
       *
       * The tab router's default is `firstRoute`, which returns to
       * `routes[0]` — the first `Tabs.Screen` declared below, which is
       * Insights. So the device back button from Money, Splits or Profile
       * landed on a tab the user had not asked for and might never have
       * opened. The bar is ordered Insights · Money · Home · Splits · Profile
       * because Home belongs under the thumb, not first, so the first tab and
       * the home tab are different routes and the default cannot be right here.
       *
       * `initialRouteName` has to be spelled out for `initialRoute` to mean
       * anything: the router resolves it with `findIndex`, and falls back to
       * index 0 — Insights again — when the name matches nothing. It also
       * fixes a smaller thing, that the navigator used to mount on Insights and
       * be navigated to Home a frame later, because `/` resolves to `index`.
       */
      backBehavior="initialRoute"
      initialRouteName="index"
      /*
       * The bar is the app's own (`FloatingTabBar`): it floats over the page
       * on a 16 gutter, so each tab's screen runs to the bottom of the window
       * and leaves room under its last row with `useTabBarSpace()`.
       */
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        animation: 'shift',
      }}>
      {/* Each tab's icon is drawn by the bar, which knows the five by name. */}
      <Tabs.Screen name="insight" options={{ title: 'Insights' }} />
      <Tabs.Screen name="money" options={{ title: 'Money' }} />
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="split" options={{ title: 'Splits' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
      {/* No tab of its own: the bar is not drawn while it is open. */}
      <Tabs.Screen name="app-mood" options={{ href: null, title: 'App Mood' }} />
    </Tabs>
    </>
  );
}
