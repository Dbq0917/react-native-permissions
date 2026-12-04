import {AppState, type AppStateStatus} from 'react-native';
import {settlePermissions, type PermissionCheckResult, type PermissionCheckResults} from './batch';
import {methods} from './methods';
import type {Permission, PermissionStatus} from './types';
import {uniq} from './utils';

type CheckerOptions = {
  check?: (permission: Permission) => Promise<PermissionStatus>;
  onAppStateChange?: (listener: (status: AppStateStatus) => void) => () => void;
  recheckOn?: AppStateStatus;
};

export type PermissionChecker = {
  check<P extends Permission[]>(permissions: P): Promise<PermissionCheckResults<P[number]>>;
  getSnapshot(): PermissionCheckResults;
  refresh<P extends Permission[]>(permissions: P): Promise<PermissionCheckResults<P[number]>>;
  remove(): void;
};

export const createPermissionChecker = (options: CheckerOptions): PermissionChecker => {
  const {onAppStateChange, recheckOn = 'active'} = options;
  const check =
    options.check ??
    ((permission: Permission): Promise<PermissionStatus> => methods.check(permission));

  let generation = 0;
  let watched: Permission[] = [];
  let snapshot: Record<string, PermissionCheckResult> = {};

  const runCheck = async <P extends Permission[]>(
    permissions: P,
    requestGeneration: number,
  ): Promise<PermissionCheckResults<P[number]>> => {
    const results = await settlePermissions(permissions, check);

    // A newer check already started: never let a late response overwrite it.
    if (requestGeneration !== generation) {
      return results;
    }

    snapshot = {...snapshot, ...results};

    return results;
  };

  const startCheck = <P extends Permission[]>(
    permissions: P,
  ): Promise<PermissionCheckResults<P[number]>> => {
    const requestGeneration = ++generation;
    watched = uniq([...watched, ...permissions]);

    return runCheck(permissions, requestGeneration);
  };

  const refresh = <P extends Permission[]>(
    permissions: P,
  ): Promise<PermissionCheckResults<P[number]>> => {
    const requestGeneration = ++generation;

    return runCheck(permissions, requestGeneration);
  };

  const handleAppStateChange = (status: AppStateStatus): void => {
    if (status === recheckOn && watched.length > 0) {
      // Re-read every permission that may have changed while the app was away.
      void refresh(watched);
    }
  };

  const removeSubscription = onAppStateChange
    ? onAppStateChange(handleAppStateChange)
    : AppState.addEventListener('change', handleAppStateChange).remove;

  return {
    check: startCheck,
    getSnapshot: () => snapshot as PermissionCheckResults,
    refresh,
    remove: removeSubscription,
  };
};
