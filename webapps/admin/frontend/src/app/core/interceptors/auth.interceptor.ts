import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { TokenService } from '../services/token.service';

function isApiRequest(url: string): boolean {
  if (url.startsWith('/api/')) {
    return true;
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return url.startsWith(`${window.location.origin}/api/`);
  }
  return false;
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isApiRequest(req.url) || req.headers.has('Authorization')) {
    return next(req);
  }

  const tokenService = inject(TokenService);
  const token = tokenService.getToken();

  if (!token || tokenService.isTokenExpired()) {
    return next(req);
  }

  const authReq = req.clone({
    setHeaders: {
      Authorization: `Bearer ${token}`
    }
  });

  return next(authReq);
};
