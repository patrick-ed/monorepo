import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import {
  TrafficHealthResponse,
  TrafficHealthService
} from '../../../core/services/traffic-health.service';
import { TrafficHealthComponent } from './traffic-health.component';

describe('TrafficHealthComponent', () => {
  let component: TrafficHealthComponent;
  let fixture: ComponentFixture<TrafficHealthComponent>;
  let serviceSpy: jasmine.SpyObj<TrafficHealthService>;

  const sampleResponse: TrafficHealthResponse = {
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
        latencyMs: 10,
        error: null
      },
      {
        host: 'statify.patrickdd.com',
        upstream: 'statify-backend:8080',
        probeUrl: 'http://statify-backend:8080/api/v1/status',
        status: 'DOWN',
        httpStatus: null,
        latencyMs: 2001,
        error: 'timeout'
      }
    ],
    trafficByHost: [
      {
        host: 'admin.patrickdd.com',
        window15m: { total: 100, status2xx: 98, status4xx: 2, status5xx: 0 },
        window1h: { total: 400, status2xx: 390, status4xx: 10, status5xx: 0 }
      },
      {
        host: 'statify.patrickdd.com',
        window15m: { total: 50, status2xx: 40, status4xx: 2, status5xx: 8 },
        window1h: { total: 200, status2xx: 180, status4xx: 5, status5xx: 15 }
      }
    ],
    recentErrors: [
      {
        timestamp: '2026-12-19T16:40:09Z',
        status: 502,
        host: 'statify.patrickdd.com',
        method: 'GET',
        path: '/api/v1/status',
        upstream: 'statify-backend:8080',
        requestTimeMs: 2001
      },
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

  beforeEach(async () => {
    serviceSpy = jasmine.createSpyObj<TrafficHealthService>('TrafficHealthService', ['getTrafficHealth']);
    serviceSpy.getTrafficHealth.and.returnValue(of(sampleResponse));

    await TestBed.configureTestingModule({
      imports: [TrafficHealthComponent],
      providers: [{ provide: TrafficHealthService, useValue: serviceSpy }]
    }).compileComponents();

    fixture = TestBed.createComponent(TrafficHealthComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create and load initial traffic health telemetry', () => {
    expect(component).toBeTruthy();
    expect(serviceSpy.getTrafficHealth).toHaveBeenCalledTimes(1);
    expect(component.servicesUpCount).toBe(1);
    expect(component.totalServicesCount).toBe(2);
    expect(component.avgLatencyMs).toBe(10);
    expect(component.totalRequestsInWindow).toBe(150);
    expect(component.total5xxInWindow).toBe(8);
    expect(component.degradedAlertText).toContain('[ALERT]');
  });

  it('should switch between 15m and 1h windows and TABLE/CARDS views', () => {
    component.setWindow('1h');
    expect(component.totalRequestsInWindow).toBe(600);
    expect(component.total5xxInWindow).toBe(15);

    component.setViewMode('cards');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cards-grid')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.table-wrapper')).toBeNull();
  });

  it('should filter recent errors when clicking a subdomain row and by code severity', () => {
    component.toggleHostFilter('statify.patrickdd.com');
    expect(component.filteredErrors.length).toBe(1);
    expect(component.filteredErrors[0].status).toBe(502);

    // Clicking the same host again clears filter back to all
    component.toggleHostFilter('statify.patrickdd.com');
    expect(component.hostFilter).toBe('all');
    expect(component.filteredErrors.length).toBe(2);

    component.setCodeFilter('4xx');
    expect(component.filteredErrors.length).toBe(1);
    expect(component.filteredErrors[0].status).toBe(401);
  });

  it('should display missing log volume warning when logVolumeAvailable is false', () => {
    serviceSpy.getTrafficHealth.and.returnValue(
      of({
        ...sampleResponse,
        logVolumeAvailable: false,
        trafficByHost: [],
        recentErrors: []
      })
    );

    component.refresh();
    fixture.detectChanges();

    expect(component.logVolumeAvailable).toBeFalse();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Nginx log volume unavailable');
  });

  it('should parse HTTP errors with parseHttpError', () => {
    serviceSpy.getTrafficHealth.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }))
    );

    component.refresh();
    fixture.detectChanges();

    expect(component.fetchError).toBeTruthy();
    expect(component.fetchError?.message).toBe('503: cannot reach admin backend.');
  });
});
