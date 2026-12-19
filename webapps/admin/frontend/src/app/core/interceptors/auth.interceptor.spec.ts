import { HttpClient, HttpHeaders, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { TokenService } from '../services/token.service';
import { authInterceptor } from './auth.interceptor';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj<TokenService>('TokenService', [
      'getToken',
      'isTokenExpired'
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: TokenService, useValue: tokenServiceSpy }
      ]
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('attaches Bearer token to /api/ requests when token is present and not expired', () => {
    tokenServiceSpy.getToken.and.returnValue('valid-jwt-token');
    tokenServiceSpy.isTokenExpired.and.returnValue(false);

    http.get('/api/v1/system/telemetry').subscribe();

    const req = httpMock.expectOne('/api/v1/system/telemetry');
    expect(req.request.headers.get('Authorization')).toBe('Bearer valid-jwt-token');
    req.flush({});
  });

  it('never attaches Authorization header to external URLs', () => {
    tokenServiceSpy.getToken.and.returnValue('valid-jwt-token');
    tokenServiceSpy.isTokenExpired.and.returnValue(false);

    http.get('https://dns.google/resolve?name=patrickdd.com').subscribe();

    const req = httpMock.expectOne('https://dns.google/resolve?name=patrickdd.com');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  it('never attaches Authorization header to external URLs with /api/ in path', () => {
    tokenServiceSpy.getToken.and.returnValue('valid-jwt-token');
    tokenServiceSpy.isTokenExpired.and.returnValue(false);

    http.get('https://example.com/api/v1/public').subscribe();

    const req = httpMock.expectOne('https://example.com/api/v1/public');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  it('does not attach Authorization header when token is missing', () => {
    tokenServiceSpy.getToken.and.returnValue(null);

    http.get('/api/v1/containers').subscribe();

    const req = httpMock.expectOne('/api/v1/containers');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(tokenServiceSpy.isTokenExpired).not.toHaveBeenCalled();
    req.flush({});
  });

  it('does not attach Authorization header when token is expired', () => {
    tokenServiceSpy.getToken.and.returnValue('expired-jwt-token');
    tokenServiceSpy.isTokenExpired.and.returnValue(true);

    http.get('/api/v1/containers').subscribe();

    const req = httpMock.expectOne('/api/v1/containers');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({});
  });

  it('preserves existing Authorization header if already set', () => {
    tokenServiceSpy.getToken.and.returnValue('valid-jwt-token');
    tokenServiceSpy.isTokenExpired.and.returnValue(false);

    const headers = new HttpHeaders({ Authorization: 'Bearer custom-token' });
    http.get('/api/v1/monitoring/traffic-health', { headers }).subscribe();

    const req = httpMock.expectOne('/api/v1/monitoring/traffic-health');
    expect(req.request.headers.get('Authorization')).toBe('Bearer custom-token');
    req.flush({});
  });
});
