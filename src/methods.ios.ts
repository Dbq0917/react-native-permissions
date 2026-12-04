import {settlePermissions, toStatuses} from './batch';
import type {Contract} from './contract';
import NativeModule from './specs/NativeRNPermissions';
import type {LocationAccuracy, NotificationsResponse, PermissionStatus} from './types';
import {canScheduleExactAlarms, canUseFullScreenIntent} from './unsupportedMethods';

const openContactPicker: Contract['openContactPicker'] = async () => {
  await NativeModule.openContactPicker();
};

const openPhotoPicker: Contract['openPhotoPicker'] = async () => {
  await NativeModule.openPhotoPicker();
};

const openSettings: Contract['openSettings'] = async (type = 'application') => {
  await NativeModule.openSettings(type);
};

const check: Contract['check'] = async (permission) => {
  const status = (await NativeModule.check(permission)) as PermissionStatus;
  return status;
};

const request: Contract['request'] = async (permission) => {
  const status = (await NativeModule.request(permission)) as PermissionStatus;
  return status;
};

const checkLocationAccuracy: Contract['checkLocationAccuracy'] = async () => {
  const accuracy = (await NativeModule.checkLocationAccuracy()) as LocationAccuracy;
  return accuracy;
};

const requestLocationAccuracy: Contract['requestLocationAccuracy'] = async ({purposeKey}) => {
  const accuracy = (await NativeModule.requestLocationAccuracy(purposeKey)) as LocationAccuracy;
  return accuracy;
};

const checkNotifications: Contract['checkNotifications'] = async () => {
  const response = (await NativeModule.checkNotifications()) as NotificationsResponse;
  return response;
};

const requestNotifications: Contract['requestNotifications'] = async (
  options = ['alert', 'badge', 'sound'],
) => {
  const response = (await NativeModule.requestNotifications(options)) as NotificationsResponse;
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
  requestNotifications,
};
