import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import {
  ContainerStatusResponse,
  ContainerStatusService
} from '../../../core/services/container-status.service';
import { ContainerStatusComponent } from './container-status.component';

describe('ContainerStatusComponent', () => {
  let component: ContainerStatusComponent;
  let fixture: ComponentFixture<ContainerStatusComponent>;
  let serviceSpy: jasmine.SpyObj<ContainerStatusService>;

  const sampleResponse: ContainerStatusResponse = {
    fetchedAt: '2026-12-19T12:00:00Z',
    containers: [
      {
        id: '111111111111',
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
      },
      {
        id: '222222222222',
        name: 'statify-backend',
        stack: 'statify',
        image: 'ghcr.io/patrick-ed/monorepo/statify-backend:latest',
        state: 'EXITED',
        status: 'Exited (137) 12 minutes ago',
        uptime: 'Exited (137) 12 minutes ago',
        restarts: 4,
        cpuPercent: 0.0,
        memMb: 0,
        memLimitMb: 1024
      }
    ],
    summary: {
      total: 2,
      running: 1,
      restarting: 0,
      exited: 1,
      totalCpuPercent: 2.1,
      totalMemMb: 284
    }
  };

  beforeEach(async () => {
    serviceSpy = jasmine.createSpyObj<ContainerStatusService>('ContainerStatusService', ['getContainers']);
    serviceSpy.getContainers.and.returnValue(of(sampleResponse));

    await TestBed.configureTestingModule({
      imports: [ContainerStatusComponent],
      providers: [{ provide: ContainerStatusService, useValue: serviceSpy }]
    }).compileComponents();

    fixture = TestBed.createComponent(ContainerStatusComponent);
    component = fixture.componentInstance;
  });

  it('renders grouped containers, summary strip, and degraded banner without write actions', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(serviceSpy.getContainers).toHaveBeenCalledWith(false);
    expect(component.stackGroups.length).toBe(2);
    expect(component.summary.total).toBe(2);
    expect(component.summary.running).toBe(1);
    expect(component.summary.exited).toBe(1);

    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('[read-only]');
    expect(el.textContent).toContain('portfolio-backend');
    expect(el.textContent).toContain('statify-backend');
    expect(el.querySelector('[data-testid="degraded-banner"]')).toBeTruthy();

    // Ensure no restart/stop/delete buttons exist
    const buttons = Array.from(el.querySelectorAll('button')).map((b) => (b.textContent ?? '').toLowerCase());
    expect(buttons.some((text) => text.includes('restart') || text.includes('stop') || text.includes('delete'))).toBeFalse();

    fixture.destroy();
  }));

  it('filters containers by stack tab', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    component.selectStack('portfolio');
    fixture.detectChanges();

    expect(component.stackGroups.length).toBe(1);
    expect(component.stackGroups[0].stack).toBe('portfolio');
    expect(component.summary.total).toBe(1);

    fixture.destroy();
  }));

  it('polls every 30s and triggers forceRefresh on manual refresh click', fakeAsync(() => {
    fixture.detectChanges();
    tick(0);
    expect(serviceSpy.getContainers).toHaveBeenCalledTimes(1);

    tick(30000);
    expect(serviceSpy.getContainers).toHaveBeenCalledTimes(2);
    expect(serviceSpy.getContainers).toHaveBeenCalledWith(false);

    component.manualRefresh();
    tick(0);
    expect(serviceSpy.getContainers).toHaveBeenCalledTimes(3);
    expect(serviceSpy.getContainers).toHaveBeenCalledWith(true);

    fixture.destroy();
  }));

  it('displays 503 error banner when docker socket proxy is unavailable', fakeAsync(() => {
    serviceSpy.getContainers.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 503,
            error: { error: 'Docker socket proxy unavailable' }
          })
      )
    );

    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(component.error).toBeTruthy();
    expect(component.error?.status).toBe(503);
    const banner: HTMLElement | null = fixture.nativeElement.querySelector('[data-testid="error-banner"]');
    expect(banner).toBeTruthy();
    expect(banner?.textContent).toContain('DOCKER SOCKET PROXY UNAVAILABLE');

    fixture.destroy();
  }));
});
