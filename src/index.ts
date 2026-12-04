import {methods} from './methods';
import {PERMISSIONS} from './permissions';
import {RESULTS} from './results';

export type {PermissionCheckResult, PermissionCheckResults} from './batch';
export {createPermissionChecker} from './checker';
export type {PermissionChecker} from './checker';
export {PERMISSIONS} from './permissions';
export {RESULTS} from './results';

export * from './types';

export const canScheduleExactAlarms = methods.canScheduleExactAlarms;
export const canUseFullScreenIntent = methods.canUseFullScreenIntent;
export const check = methods.check;
export const checkDetailed = methods.checkDetailed;
export const checkLocationAccuracy = methods.checkLocationAccuracy;
export const checkMultiple = methods.checkMultiple;
export const checkNotifications = methods.checkNotifications;
export const openContactPicker = methods.openContactPicker;
export const openPhotoPicker = methods.openPhotoPicker;
export const openSettings = methods.openSettings;
export const request = methods.request;
export const requestDetailed = methods.requestDetailed;
export const requestLocationAccuracy = methods.requestLocationAccuracy;
export const requestMultiple = methods.requestMultiple;
export const requestNotifications = methods.requestNotifications;

export default {
  PERMISSIONS,
  RESULTS,

  canScheduleExactAlarms,
  canUseFullScreenIntent,
  check,
  checkDetailed,
  checkLocationAccuracy,
  checkMultiple,
  checkNotifications,
  openContactPicker,
  openPhotoPicker,
  openSettings,
  request,
  requestDetailed,
  requestLocationAccuracy,
  requestMultiple,
  requestNotifications,
};
