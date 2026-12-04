import type {PermissionCheckResults} from './batch';
import type {
  LocationAccuracy,
  LocationAccuracyOptions,
  NotificationOption,
  NotificationsResponse,
  Permission,
  PermissionStatus,
  Rationale,
} from './types';

export type Contract = {
  canScheduleExactAlarms(): Promise<boolean>;
  canUseFullScreenIntent(): Promise<boolean>;
  check(permission: Permission): Promise<PermissionStatus>;
  checkDetailed<P extends Permission[]>(permissions: P): Promise<PermissionCheckResults<P[number]>>;
  checkLocationAccuracy(): Promise<LocationAccuracy>;
  checkMultiple<P extends Permission[]>(
    permissions: P,
  ): Promise<Record<P[number], PermissionStatus>>;
  checkNotifications(): Promise<NotificationsResponse>;
  openContactPicker(): Promise<void>;
  openPhotoPicker(): Promise<void>;
  openSettings(type?: 'application' | 'alarms' | 'fullscreen' | 'notifications'): Promise<void>;
  request(permission: Permission, rationale?: Rationale): Promise<PermissionStatus>;
  requestDetailed<P extends Permission[]>(
    permissions: P,
  ): Promise<PermissionCheckResults<P[number]>>;
  requestLocationAccuracy(options: LocationAccuracyOptions): Promise<LocationAccuracy>;
  requestMultiple<P extends Permission[]>(
    permissions: P,
  ): Promise<Record<P[number], PermissionStatus>>;
  requestNotifications(
    options?: NotificationOption[],
    rationale?: Rationale,
  ): Promise<NotificationsResponse>;
};
