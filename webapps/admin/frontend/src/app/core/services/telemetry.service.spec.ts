import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SystemTelemetry, TelemetryService } from './telemetry.service';

describe('TelemetryService', () => {
  let service: TelemetryService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(TelemetryService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should fetch system telemetry from GET /api/v1/system/telemetry', () => {
    const mockTelemetry: SystemTelemetry = {
      collectedAt: '2026-12-19T16:40:12Z',
      hostname: 'raspberrypi',
      kernelVersion: 'Linux 6.6',
      cpuCores: 4,
      cpuTempCelsius: 48.2,
      loadAverage: {
        oneMinute: 0.42,
        fiveMinutes: 0.38,
        fifteenMinutes: 0.31,
      },
      memory: {
        totalBytes: 4294967296,
        availableBytes: 2147483648,
        usedBytes: 2147483648,
        usedPercent: 50.0,
        swapTotalBytes: 2147483648,
        swapFreeBytes: 2018508800,
        swapUsedBytes: 128849018,
        swapUsedPercent: 6.0,
      },
      disk: {
        path: '/',
        totalBytes: 31568009625,
        freeBytes: 18575734374,
        usedBytes: 12992275251,
        usedPercent: 41.2,
      },
      uptimeSeconds: 1233138,
      uptimeFormatted: '14 days, 6 hours, 32 minutes, 18 seconds',
    };

    let received: SystemTelemetry | undefined;
    service.getTelemetry().subscribe((data) => {
      received = data;
    });

    const req = httpMock.expectOne('/api/v1/system/telemetry');
    expect(req.request.method).toBe('GET');
    req.flush(mockTelemetry);

    expect(received).toEqual(mockTelemetry);
  });
});
