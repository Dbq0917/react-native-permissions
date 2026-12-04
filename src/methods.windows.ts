import {settlePermissions, toStatuses} from './batch';
import type {Contract} from './contract';
import NativeModule from './specs/NativeRNPermissions';
import type {NotificationsResponse, PermissionStatus} from './types';
import {
  canScheduleExactAlarms,
  canUseFullScreenIntent,
  checkLocationAccuracy,
  openContactPicker,
  openPhotoPicker,
  requestLocationAccuracy,
} from './unsupportedMethods';

const openSettings: Contract['openSettings'] = async () => {
  await NativeModule.openSettings('N/A');
};

const check: Contract['check'] = async (permission) => {
  const response = (await NativeModule.check(permission)) as PermissionStatus;
  return response;
};

const request: Contract['request'] = async (permission) => {
  const response = (await NativeModule.request(permission)) as PermissionStatus;
  return response;
};

const checkNotifications: Contract['checkNotifications'] = async () => {
  const response = (await NativeModule.checkNotifications()) as NotificationsResponse;
  return response;
};

const checkMultiple: Contract['checkMultiple'] = async (permissions) => {
  return toStatuses(await settlePermissions(permissions, check));
};

const requestMultiple: Contract['requestMultiple'] = async (permissions) => {
  return toStatuses(await settlePermissions(permissions, request));
};

const checkDetailed: Contract['checkDetailed'] = (permissions) => {
  return settlePermissions(permissions, check);
};

const requestDetailed: Contract['requestDetailed'] = (permissions) => {
  return settlePermissions(permissions, request);
};

export const methods: Contract = {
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
  requestNotifications: checkNotifications,
};
