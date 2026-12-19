import { HttpErrorResponse } from '@angular/common/http';
import { parseHttpError } from './http-error.util';

describe('parseHttpError', () => {
  it('parses JSON string error body from 401 responses as inline error', () => {
    const err = new HttpErrorResponse({
      status: 401,
      error: JSON.stringify({ error: 'Invalid username or password' })
    });
    expect(parseHttpError(err)).toEqual({
      kind: 'inline',
      severity: 'error',
      status: 401,
      message: 'error: invalid username or password'
    });
  });

  it('parses 429 rate limit responses as system warning', () => {
    const err = new HttpErrorResponse({
      status: 429,
      error: 'Too Many Requests'
    });
    expect(parseHttpError(err)).toEqual({
      kind: 'system',
      severity: 'warning',
      status: 429,
      message: '429: too many requests. wait 60s and retry.'
    });
  });

  it('parses status 0 network errors as 503 system error', () => {
    const err = new HttpErrorResponse({
      status: 0,
      error: new ProgressEvent('error')
    });
    expect(parseHttpError(err)).toEqual({
      kind: 'system',
      severity: 'error',
      status: 503,
      message: '503: cannot reach admin backend.'
    });
  });

  it('falls back gracefully for non-HTTP errors', () => {
    expect(parseHttpError(new Error('boom'), 'Invalid or expired OTP')).toEqual({
      kind: 'inline',
      severity: 'error',
      message: 'error: invalid or expired otp'
    });
  });
});
