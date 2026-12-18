import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AboutComponent } from './about.component';

describe('AboutComponent', () => {
  let component: AboutComponent;
  let fixture: ComponentFixture<AboutComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AboutComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AboutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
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
