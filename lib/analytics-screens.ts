const trackedScreens: ReadonlyMap<string, string> = new Map([
  ['/', 'home'],
  ['/transactions', 'transactions'],
  ['/money', 'money'],
  ['/insight', 'insights'],
  ['/split', 'splits'],
  ['/profile', 'profile'],
  ['/notifications', 'notifications'],
  ['/billing', 'billing'],
  ['/goals', 'goals'],
  ['/money-check', 'money_check'],
  ['/cards', 'cards'],
]);

/** Only fixed route names become analytics labels. */
export const analyticsScreen = (pathname: string): string | undefined => trackedScreens.get(pathname);
