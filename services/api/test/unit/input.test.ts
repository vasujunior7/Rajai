import { CounterInput, CreateJobInput, ErrorBody, HandoffInput } from '@oddjobs/contracts';
import { describe, expect, it } from 'vitest';
import { readInput } from '../../src/domain/input';
import { ApiError, errorResponse } from '../../src/http';

function refused(run: () => unknown): ApiError {
  try {
    run();
  } catch (err) {
    if (err instanceof ApiError) return err;
    throw err;
  }
  throw new Error('nothing was thrown');
}

describe('readInput', () => {
  it('gives the parsed value, with the defaults and the trims of the schema', () => {
    expect(readInput(CounterInput, { price: 25, version: 2, note: '  ok  ' })).toEqual({ price: 25, version: 2, note: 'ok' });
    expect(readInput(CounterInput, { price: 25, version: 2 })).toEqual({ price: 25, version: 2, note: '' });
  });

  it('answers 400 VALIDATION_FAILED with one entry in fields for each field that is wrong', () => {
    const err = refused(() => readInput(CounterInput, { price: 501, version: 0, note: 7 }));
    const res = errorResponse(err, 'req-1');
    expect(res.statusCode).toBe(400);
    const { error } = ErrorBody.parse(JSON.parse(res.body));
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(error.fields ?? {}).sort()).toEqual(['note', 'price', 'version']);
  });

  it('names a field by its path and takes the message of the schema', () => {
    const input = { kind: 'FETCH', title: 'Tea', pickup: 'Canteen', dropArea: 'Hostel 4', listedPrice: 20, deadline: '2026-12-20T08:00:00.000Z', lat: 28.61 };
    expect(refused(() => readInput(CreateJobInput, input)).detail.fields).toEqual({ lon: 'lat and lon come together' });
  });

  it('names the body when there is none or it is not an object', () => {
    expect(Object.keys(refused(() => readInput(HandoffInput, undefined)).detail.fields ?? {})).toEqual(['body']);
    expect(Object.keys(refused(() => readInput(HandoffInput, 'text')).detail.fields ?? {})).toEqual(['body']);
  });

  it('does not put the value that was sent into the answer', () => {
    const err = refused(() => readInput(HandoffInput, { code: 'secret-9911' }));
    expect(JSON.stringify(errorResponse(err, 'req-1'))).not.toContain('9911');
  });
});
