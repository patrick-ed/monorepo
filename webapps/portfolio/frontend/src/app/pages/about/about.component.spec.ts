import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AboutComponent } from './about.component';

describe('AboutComponent', () => {
  let component: AboutComponent;
  let fixture: ComponentFixture<AboutComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    sessionStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AboutComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    })
    .compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AboutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const visitReq = httpMock.expectOne('/api/v1/stats/visit');
    expect(visitReq.request.method).toBe('POST');
    visitReq.flush({ visitors: 312, pings: 1428 });
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should display visitor and ping counts and record visit once per session', () => {
    expect(sessionStorage.getItem('portfolio_visited')).toBe('1');
    const telemetry = fixture.nativeElement.querySelector('.telemetry-line') as HTMLElement;
    expect(telemetry).toBeTruthy();
    expect(telemetry.textContent).toContain('312 visitors');
    expect(telemetry.textContent).toContain('1,428 pings');

    // Subsequent mount in the same session should GET /api/v1/stats instead of POST /visit
    const secondFixture = TestBed.createComponent(AboutComponent);
    secondFixture.detectChanges();
    const statsReq = httpMock.expectOne('/api/v1/stats');
    expect(statsReq.request.method).toBe('GET');
    statsReq.flush({ visitors: 312, pings: 1428 });
    secondFixture.destroy();
  });

  it('should send a ping and increment the displayed ping count', () => {
    const pingBtn = fixture.nativeElement.querySelector('.ping-link') as HTMLButtonElement;
    expect(pingBtn.textContent?.trim()).toBe('ping');

    pingBtn.click();
    const pingReq = httpMock.expectOne('/api/v1/ping');
    expect(pingReq.request.method).toBe('GET');
    pingReq.flush({ response: 'Pong' });
    fixture.detectChanges();

    expect(component.pings).toBe(1429);
    expect(pingBtn.textContent?.trim()).toBe('pong');
    expect(pingBtn.disabled).toBeTrue();
  });

  it('should return "Less than a year" before the first anniversary', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2025, 7, 15));
      expect(component.experienceDuration).toBe('Less than a year');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should return "More than one year" after the first anniversary', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2025, 11, 15));
      expect(component.experienceDuration).toBe('More than one year');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should return "More than two years" starting September 2026', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2026, 8, 1));
      expect(component.experienceDuration).toBe('More than two years');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should render the updated About section paragraphs in December 2026', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2026, 11, 18));
      expect(component.experienceDuration).toBe('More than two years');
      fixture.detectChanges();

      const paragraphs = Array.from(
        fixture.nativeElement.querySelectorAll('section.about p')
      ).map((p) => (p as HTMLElement).textContent?.trim());

      expect(paragraphs).toEqual([
        'More than two years of experience across a wide range of areas. First joined as part of the Android Health team creating Android Framework APIs for Health Connect.',
        "Now I work on the Health Ecosystems Integration Team. I'm currently doing work on the Google Health app for iOS.",
        'i like to build fun and cool projects',
      ]);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should return "More than three years" in September 2027', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2027, 8, 1));
      expect(component.experienceDuration).toBe('More than three years');
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should format compound numbers like twenty-one in September 2045', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2045, 8, 1));
      expect(component.experienceDuration).toBe('More than twenty-one years');
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
