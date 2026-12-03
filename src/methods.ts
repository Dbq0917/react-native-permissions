import type {Contract} from './contract';
import type {PermissionForegroundSubscriber} from './permissionCoordinator';
import {RESULTS} from './results';
import type {PermissionStatus} from './types';
import {
  checkLocationAccuracy,
  openContactPicker,
  openPhotoPicker,
  requestLocationAccuracy,
} from './unsupportedMethods';

/**
 * Default (unsupported) platform has no app foreground lifecycle source, so the
 * coordinator's foreground invalidation subscription is a no-op. Platform method files
 * provide the React Native `AppState` backed implementation.
 */
export const subscribeToForeground: PermissionForegroundSubscriber = () => {
  return (): void => {};
};

const check: Contract['check'] = async () => {
  return RESULTS.UNAVAILABLE;
};

const checkNotifications: Contract['checkNotifications'] = async () => {
  return {status: RESULTS.UNAVAILABLE, settings: {}};
};

const checkMultiple: Contract['checkMultiple'] = async (permissions) => {
  const output: Record<string, PermissionStatus> = {};

  for (const permission of permissions) {
    output[permission] = RESULTS.UNAVAILABLE;
  }

  return output as Awaited<ReturnType<Contract['checkMultiple']>>;
};

export const methods: Contract = {
  canScheduleExactAlarms: Promise.reject,
  canUseFullScreenIntent: Promise.reject,
  check,
  checkLocationAccuracy,
  checkMultiple,
  checkNotifications,
  openContactPicker,
  openPhotoPicker,
  openSettings: Promise.reject,
  request: check,
  requestLocationAccuracy,
  requestMultiple: checkMultiple,
  requestNotifications: checkNotifications,
};
