import {RESULTS} from './results';
import type {Permission, PermissionStatus} from './types';
import {uniq} from './utils';

export type PermissionCheckResult = {
  status: PermissionStatus;
  error?: string;
};

export type PermissionCheckResults<P extends Permission = Permission> = Record<
  P,
  PermissionCheckResult
>;

export type PermissionMethod = (permission: Permission) => Promise<PermissionStatus>;

const getErrorReason = (reason: unknown): string => {
  if (reason instanceof Error) {
    return reason.message;
  }

  if (typeof reason === 'string') {
    return reason;
  }

  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason);
  }
};

export const settlePermissions = async <P extends Permission[]>(
  permissions: P,
  method: PermissionMethod,
): Promise<PermissionCheckResults<P[number]>> => {
  const uniquePermissions = uniq(permissions) as P;

  const settled = await Promise.allSettled(
    uniquePermissions.map((permission) => method(permission)),
  );

  const output = {} as PermissionCheckResults<P[number]>;

  uniquePermissions.forEach((permission, index) => {
    const entry = settled[index];

    if (entry?.status === 'fulfilled') {
      (output as Record<string, PermissionCheckResult>)[permission] = {
        status: entry.value,
      };
    } else {
      const reason = entry?.status === 'rejected' ? entry.reason : new Error('Unknown error');

      (output as Record<string, PermissionCheckResult>)[permission] = {
        status: RESULTS.UNAVAILABLE,
        error: getErrorReason(reason),
      };
    }
  });

  return output;
};

export const toStatuses = <P extends Permission>(
  results: PermissionCheckResults<P>,
): Record<P, PermissionStatus> => {
  const output = {} as Record<P, PermissionStatus>;

  for (const permission of Object.keys(results) as P[]) {
    output[permission] = results[permission].status;
  }

  return output;
};

export const fromStatuses = <P extends Permission>(
  statuses: Record<P, PermissionStatus>,
): PermissionCheckResults<P> => {
  const output = {} as PermissionCheckResults<P>;

  for (const permission of Object.keys(statuses) as P[]) {
    output[permission] = {status: statuses[permission]};
  }

  return output;
};
