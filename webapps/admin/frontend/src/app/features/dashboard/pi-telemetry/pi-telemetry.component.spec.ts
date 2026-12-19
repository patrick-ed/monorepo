import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { SystemTelemetry, TelemetryService } from '../../../core/services/telemetry.service';
import { PiTelemetryComponent } from './pi-telemetry.component';

function createSampleTelemetry(overrides: Partial<SystemTelemetry> = {}): SystemTelemetry {
  return {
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
      totalBytes: 4 * 1024 * 1024 * 1024,
      availableBytes: 2 * 1024 * 1024 * 1024,
      usedBytes: 2 * 1024 * 1024 * 1024,
      usedPercent: 50.0,
      swapTotalBytes: 2 * 1024 * 1024 * 1024,
      swapFreeBytes: 1.88 * 1024 * 1024 * 1024,
      swapUsedBytes: 0.12 * 1024 * 1024 * 1024,
      swapUsedPercent: 6.0,
    },
    disk: {
      path: '/',
      totalBytes: 30 * 1024 * 1024 * 1024,
      freeBytes: 18 * 1024 * 1024 * 1024,
      usedBytes: 12 * 1024 * 1024 * 1024,
      usedPercent: 40.0,
    },
    uptimeSeconds: 1233138,
    uptimeFormatted: '14 days, 6 hours, 32 minutes, 18 seconds',
    ...overrides,
  };
}

describe('PiTelemetryComponent', () => {
  let component: PiTelemetryComponent;
  let fixture: ComponentFixture<PiTelemetryComponent>;
  let telemetryServiceSpy: jasmine.SpyObj<TelemetryService>;

  beforeEach(async () => {
    telemetryServiceSpy = jasmine.createSpyObj<TelemetryService>('TelemetryService', ['getTelemetry']);
    telemetryServiceSpy.getTelemetry.and.returnValue(of(createSampleTelemetry()));

    await TestBed.configureTestingModule({
      imports: [PiTelemetryComponent],
      providers: [{ provide: TelemetryService, useValue: telemetryServiceSpy }],
    }).compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('should create and render normal telemetry state', () => {
    fixture = TestBed.createComponent(PiTelemetryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component).toBeTruthy();
    expect(telemetryServiceSpy.getTelemetry).toHaveBeenCalledTimes(1);
    expect(component.overallBadge.text).toBe('[OK]');

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="temp-value"]')?.textContent).toContain('48.2 °C');
    expect(el.querySelector('[data-testid="load-1m"]')?.textContent).toContain('0.42');
    expect(el.querySelector('[data-testid="uptime-value"]')?.textContent).toContain(
      '14 days, 6 hours, 32 minutes, 18 seconds'
    );
  });

  it('should flag critical thermal alert when CPU temp >= 80C', () => {
    telemetryServiceSpy.getTelemetry.and.returnValue(
      of(createSampleTelemetry({ cpuTempCelsius: 82.6 }))
    );

    fixture = TestBed.createComponent(PiTelemetryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.overallBadge.text).toBe('[CRIT · THERMAL]');
    expect(component.tempMeta.severity).toBe('crit');
    expect(component.activeAlert?.severity).toBe('error');
    expect(component.activeAlert?.message).toContain('82.6 °C');
  });

  it('should render system-error-card on HTTP error', () => {
    telemetryServiceSpy.getTelemetry.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' }))
    );

    fixture = TestBed.createComponent(PiTelemetryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.overallBadge.text).toBe('[ERR · OFFLINE]');
    expect(component.activeAlert?.retryable).toBeTrue();

    const alertEl = fixture.nativeElement.querySelector('[data-testid="telemetry-alert"]');
    expect(alertEl).toBeTruthy();
    expect(alertEl.textContent).toContain('503');
  });

  it('should poll every 15 seconds and support manual refresh', fakeAsync(() => {
    fixture = TestBed.createComponent(PiTelemetryComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(telemetryServiceSpy.getTelemetry).toHaveBeenCalledTimes(1);

    tick(15_000);
    expect(telemetryServiceSpy.getTelemetry).toHaveBeenCalledTimes(2);

    component.refresh();
    expect(telemetryServiceSpy.getTelemetry).toHaveBeenCalledTimes(3);

    component.toggleAutoPoll();
    tick(30_000);
    expect(telemetryServiceSpy.getTelemetry).toHaveBeenCalledTimes(3);

    fixture.destroy();
  }));
});
