import { HttpErrorResponse } from '@angular/common/http';

export type ErrorKind = 'inline' | 'system';
export type ErrorSeverity = 'error' | 'warning';

export interface AppError {
  kind: ErrorKind;
  severity: ErrorSeverity;
  message: string;
  status?: number;
}

function extractBackendMessage(payload: unknown): string | null {
  if (!payload) {
    return null;
  }

  if (typeof payload === 'string') {
    const trimmed = payload.trim();
    if (!trimmed) {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed === 'object' && parsed !== null) {
        const msg = (parsed as Record<string, unknown>)['error'] ?? (parsed as Record<string, unknown>)['message'];
        if (typeof msg === 'string' && msg.trim()) {
          return msg.trim();
        }
      }
    } catch {
      // Plain text response body
      return trimmed;
    }
    return null;
  }

  if (typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    const msg = record['error'] ?? record['message'];
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim();
    }
  }

  return null;
}

export function parseHttpError(error: unknown, fallbackMessage = 'something went wrong. please try again.'): AppError {
  if (error instanceof HttpErrorResponse) {
    const status = error.status;

    if (status === 0 || status === 502 || status === 503 || status === 504) {
      return {
        kind: 'system',
        severity: 'error',
        status: status || 503,
        message: '503: cannot reach admin backend.'
      };
    }

    if (status === 429) {
      return {
        kind: 'system',
        severity: 'warning',
        status: 429,
        message: '429: too many requests. wait 60s and retry.'
      };
    }

    if (status >= 500) {
      return {
        kind: 'system',
        severity: 'error',
        status,
        message: `${status}: server error. please try again later.`
      };
    }

    const backendMsg = extractBackendMessage(error.error);
    const text = (backendMsg || fallbackMessage).toLowerCase();
    return {
      kind: 'inline',
      severity: 'error',
      status,
      message: `error: ${text}`
    };
  }

  return {
    kind: 'inline',
    severity: 'error',
    message: `error: ${fallbackMessage.toLowerCase()}`
  };
}
