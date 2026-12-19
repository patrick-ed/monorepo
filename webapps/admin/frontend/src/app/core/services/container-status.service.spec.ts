import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ContainerStatusResponse, ContainerStatusService } from './container-status.service';
import { TokenService } from './token.service';

describe('ContainerStatusService', () => {
  let service: ContainerStatusService;
  let httpMock: HttpTestingController;
  let tokenServiceSpy: jasmine.SpyObj<TokenService>;

  beforeEach(() => {
    tokenServiceSpy = jasmine.createSpyObj<TokenService>('TokenService', ['getToken']);
    tokenServiceSpy.getToken.and.returnValue('test-jwt-token');

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TokenService, useValue: tokenServiceSpy }
      ]
    });

    service = TestBed.inject(ContainerStatusService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('fetches GET /api/v1/containers with Bearer token', () => {
    const mockResponse: ContainerStatusResponse = {
      fetchedAt: '2026-12-19T12:00:00Z',
      containers: [
        {
          id: 'abc123456789',
          name: 'portfolio-backend',
          stack: 'portfolio',
          image: 'ghcr.io/patrick-ed/monorepo/portfolio-backend:latest',
          state: 'RUNNING',
          status: 'Up 14 days',
          uptime: '14d 06h 12m',
          restarts: 0,
          cpuPercent: 2.1,
          memMb: 284,
          memLimitMb: 1024
        }
      ],
      summary: {
        total: 1,
        running: 1,
        restarting: 0,
        exited: 0,
        totalCpuPercent: 2.1,
        totalMemMb: 284
      }
    };

    let received: ContainerStatusResponse | undefined;
    service.getContainers().subscribe((res) => (received = res));

    const req = httpMock.expectOne('/api/v1/containers');
    expect(req.request.method).toBe('GET');
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-jwt-token');
    req.flush(mockResponse);

    expect(received).toEqual(mockResponse);
  });

  it('appends refresh=true query param when forceRefresh is true', () => {
    service.getContainers(true).subscribe();

    const req = httpMock.expectOne('/api/v1/containers?refresh=true');
    expect(req.request.method).toBe('GET');
    req.flush({
      fetchedAt: '2026-12-19T12:00:00Z',
      containers: [],
      summary: { total: 0, running: 0, restarting: 0, exited: 0, totalCpuPercent: 0, totalMemMb: 0 }
    });
  });

  it('omits Authorization header when no token is present', () => {
    tokenServiceSpy.getToken.and.returnValue(null);
    service.getContainers().subscribe();

    const req = httpMock.expectOne('/api/v1/containers');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({
      fetchedAt: '2026-12-19T12:00:00Z',
      containers: [],
      summary: { total: 0, running: 0, restarting: 0, exited: 0, totalCpuPercent: 0, totalMemMb: 0 }
    });
  });
});
