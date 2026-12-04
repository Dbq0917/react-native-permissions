import {fromStatuses} from './batch';
import type {Contract} from './contract';
import {RESULTS} from './results';
import type {PermissionStatus} from './types';
import {
  checkLocationAccuracy,
  openContactPicker,
  openPhotoPicker,
  requestLocationAccuracy,
} from './unsupportedMethods';
import {uniq} from './utils';

const check: Contract['check'] = async () => {
  return RESULTS.UNAVAILABLE;
};

const checkNotifications: Contract['checkNotifications'] = async () => {
  return {status: RESULTS.UNAVAILABLE, settings: {}};
};

const checkMultiple: Contract['checkMultiple'] = async (permissions) => {
  const output: Record<string, PermissionStatus> = {};

  for (const permission of uniq(permissions)) {
    output[permission] = RESULTS.UNAVAILABLE;
  }

  return output as Awaited<ReturnType<Contract['checkMultiple']>>;
};

export const methods: Contract = {
  canScheduleExactAlarms: Promise.reject,
  canUseFullScreenIntent: Promise.reject,
  check,
  checkDetailed: async (permissions) => fromStatuses(await checkMultiple(permissions)),
  checkLocationAccuracy,
  checkMultiple,
  checkNotifications,
  openContactPicker,
  openPhotoPicker,
  openSettings: Promise.reject,
  request: check,
  requestDetailed: async (permissions) => fromStatuses(await checkMultiple(permissions)),
  requestLocationAccuracy,
  requestMultiple: checkMultiple,
  requestNotifications: checkNotifications,
};
