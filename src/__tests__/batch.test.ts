import assert from 'node:assert/strict';
import {describe, test} from 'node:test';
import {settlePermissions, toStatuses} from '../batch.ts';
import {RESULTS} from '../results.ts';
import type {Permission, PermissionStatus} from '../types.ts';

const CAMERA = 'ios.permission.CAMERA' as Permission;
const FACE_ID = 'ios.permission.FACE_ID' as Permission;
const MICROPHONE = 'ios.permission.MICROPHONE' as Permission;

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('settlePermissions', () => {
  test('fans the group out in parallel instead of awaiting in sequence', async () => {
    const startedAt: string[] = [];
    const blocking: Array<() => void> = [];

    const method = (permission: Permission): Promise<PermissionStatus> => {
      startedAt.push(permission);

      return new Promise((resolve) => {
        blocking.push(() => resolve(RESULTS.GRANTED));
      });
    };

    const promise = settlePermissions([CAMERA, FACE_ID, MICROPHONE], method);
    await flush();

    assert.deepEqual(startedAt, [CAMERA, FACE_ID, MICROPHONE]);
    assert.equal(blocking.length, 3);

    for (const resolve of blocking) {
      resolve();
    }

    const results = await promise;

    assert.deepEqual(toStatuses(results), {
      [CAMERA]: RESULTS.GRANTED,
      [FACE_ID]: RESULTS.GRANTED,
      [MICROPHONE]: RESULTS.GRANTED,
    });
  });

  test('keeps a single entry when the same permission is listed twice', async () => {
    const calls: Permission[] = [];

    const results = await settlePermissions([CAMERA, CAMERA, FACE_ID], async (permission) => {
      calls.push(permission);
      return RESULTS.DENIED;
    });

    assert.deepEqual(calls, [CAMERA, FACE_ID]);
    assert.deepEqual(Object.keys(results), [CAMERA, FACE_ID]);
    assert.equal(results[CAMERA].status, RESULTS.DENIED);
    assert.equal(results[FACE_ID].status, RESULTS.DENIED);
  });

  test('returns a result for every permission, even when one lookup fails', async () => {
    const results = await settlePermissions([CAMERA, FACE_ID, MICROPHONE], async (permission) => {
      if (permission === FACE_ID) {
        throw new Error('boom');
      }

      return RESULTS.GRANTED;
    });

    assert.equal(results[CAMERA].status, RESULTS.GRANTED);
    assert.equal(results[CAMERA].error, undefined);
    assert.equal(results[FACE_ID].status, RESULTS.UNAVAILABLE);
    assert.equal(results[FACE_ID].error, 'boom');
    assert.equal(results[MICROPHONE].status, RESULTS.GRANTED);
  });

  test('serializes non-Error rejection reasons', async () => {
    const results = await settlePermissions([CAMERA], async () => {
      throw 'native failure';
    });

    assert.equal(results[CAMERA].status, RESULTS.UNAVAILABLE);
    assert.equal(results[CAMERA].error, 'native failure');
  });
});
