import type {Contract} from './contract';
import {methods, subscribeToForeground} from './methods';
import {createPermissionCoordinator} from './permissionCoordinator';
import {PERMISSIONS} from './permissions';
import {RESULTS} from './results';
import type {Permission} from './types';

export {PERMISSIONS} from './permissions';
export {RESULTS} from './results';

export * from './permissionCoordinator';
export * from './types';

/**
 * Single coordination entry shared by every public permission call.
 *
 * The raw platform methods (native bridge) remain the backend; this coordinator adds
 * request merging with close-old-then-bind-new semantics, a short-TTL status cache and
 * foreground invalidation. App State changes back to `active` drop every cached status
 * so edits made in the system Settings take effect on the next read.
 */
export const permissionCoordinator = createPermissionCoordinator({
  backend: {
    check: (permission) => methods.check(permission),
    request: (permission, rationale) => methods.request(permission, rationale),
  },
  subscribeToForeground,
});

export const canScheduleExactAlarms = methods.canScheduleExactAlarms;
export const canUseFullScreenIntent = methods.canUseFullScreenIntent;
export const check: Contract['check'] = (permission) => permissionCoordinator.check(permission);
export const checkLocationAccuracy = methods.checkLocationAccuracy;
export const checkMultiple = methods.checkMultiple;
export const checkNotifications = methods.checkNotifications;
export const openContactPicker = methods.openContactPicker;
export const openPhotoPicker = methods.openPhotoPicker;
export const openSettings = methods.openSettings;
export const request: Contract['request'] = (permission, rationale) =>
  permissionCoordinator.request(permission, rationale);
export const requestLocationAccuracy = methods.requestLocationAccuracy;
export const requestMultiple = methods.requestMultiple;
export const requestNotifications = methods.requestNotifications;

/** Drops cached permission statuses (one permission or all of them). */
export const invalidatePermissionCache = (permission?: Permission): void => {
  permissionCoordinator.invalidate(permission);
};

export default {
  PERMISSIONS,
  RESULTS,
  permissionCoordinator,
  invalidatePermissionCache,

  canScheduleExactAlarms,
  canUseFullScreenIntent,
  check,
  checkLocationAccuracy,
  checkMultiple,
  checkNotifications,
  openContactPicker,
  openPhotoPicker,
  openSettings,
  request,
  requestLocationAccuracy,
  requestMultiple,
  requestNotifications,
};
