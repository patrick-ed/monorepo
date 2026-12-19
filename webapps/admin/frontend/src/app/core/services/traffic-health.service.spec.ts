import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TrafficHealthResponse, TrafficHealthService } from './traffic-health.service';
import { TokenService } from './token.service';

describe('TrafficHealthService', () => {
  let service: TrafficHealthService;
  let httpMock: HttpTestingController;
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;

  const mockResponse: TrafficHealthResponse = {
    timestamp: '2026-12-19T16:40:12Z',
    logVolumeAvailable: true,
    logSourcePath: '/var/log/nginx/access.log',
    services: [
      {
        host: 'admin.patrickdd.com',
        upstream: 'admin-backend:8080',
        probeUrl: 'http://admin-backend:8080/api/v1/public/status',
        status: 'UP',
        httpStatus: 200,
        latencyMs: 9,
        error: null
      }
    ],
    trafficByHost: [
      {
        host: 'admin.patrickdd.com',
        window15m: { total: 146, status2xx: 144, status4xx: 2, status5xx: 0 },
        window1h: { total: 520, status2xx: 515, status4xx: 5, status5xx: 0 }
      }
    ],
    recentErrors: [
      {
        timestamp: '2026-12-19T16:38:19Z',
        status: 401,
        host: 'admin.patrickdd.com',
        method: 'GET',
        path: '/api/v1/monitoring/traffic-health',
        upstream: 'admin-backend:8080',
        requestTimeMs: 7
      }
    ]
  };

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj<TokenService>('TokenService', ['getToken']);

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TokenService, useValue: tokenServiceSpy }
      ]
    });

    service = TestBed.inject(TrafficHealthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should fetch traffic health with Bearer token when present', () => {
    tokenServiceSpy.getToken.and.returnValue('test-jwt-token');

    let result: TrafficHealthResponse | undefined;
    service.getTrafficHealth().subscribe(res => (result = res));

    const req = httpMock.expectOne('/api/v1/monitoring/traffic-health');
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-jwt-token');
    req.flush(mockResponse);

    expect(result).toEqual(mockResponse);
  });

  it('should omit Authorization header when token is null', () => {
    tokenServiceSpy.getToken.and.returnValue(null);

    service.getTrafficHealth().subscribe();

    const req = httpMock.expectOne('/api/v1/monitoring/traffic-health');
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush(mockResponse);
  });
});
