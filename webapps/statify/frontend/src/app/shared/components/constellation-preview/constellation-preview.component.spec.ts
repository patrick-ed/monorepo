import { SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GenreGraphData } from '../../../core/d3/interfaces';
import {
  CONSTELLATION_PALETTE,
  ConstellationPreviewComponent,
} from './constellation-preview.component';

describe('ConstellationPreviewComponent', () => {
  let fixture: ComponentFixture<ConstellationPreviewComponent>;
  let component: ConstellationPreviewComponent;

  const sampleGraphData: GenreGraphData = {
    nodes: [
      { id: 'indie rock' },
      { id: 'dream pop' },
      { id: 'shoegaze' },
      { id: 'synthwave' },
      { id: 'electronic' },
      { id: 'jazz' },
    ],
    links: [
      { source: 'indie rock', target: 'dream pop', lineWeight: 2 },
      { source: 'dream pop', target: 'shoegaze', lineWeight: 1.5 },
      { source: 'synthwave', target: 'electronic', lineWeight: 2 },
    ],
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ConstellationPreviewComponent],
    }).compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('should create with default inputs and render a canvas element', () => {
    fixture = TestBed.createComponent(ConstellationPreviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component).toBeTruthy();
    expect(component.graphData).toBeNull();
    expect(component.opacity).toBe(0.42);
    expect(component.scale).toBe(1.0);

    const canvas: HTMLCanvasElement | null = fixture.nativeElement.querySelector('canvas');
    expect(canvas).not.toBeNull();
    expect(parseFloat(canvas!.style.opacity)).toBeCloseTo(0.42, 2);
  });

  it('should build an ambient fallback constellation when graphData is null or empty', () => {
    fixture = TestBed.createComponent(ConstellationPreviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const fallbackPoints = (component as unknown as { points: { color: string }[] }).points;
    expect(fallbackPoints.length).toBeGreaterThan(0);

    component.graphData = { nodes: [], links: [] };
    component.ngOnChanges({
      graphData: new SimpleChange(null, component.graphData, false),
    });
    const emptyPoints = (component as unknown as { points: { color: string }[] }).points;
    expect(emptyPoints.length).toBe(fallbackPoints.length);
  });

  it('should deterministically project and color provided graphData using the approved palette', () => {
    fixture = TestBed.createComponent(ConstellationPreviewComponent);
    component = fixture.componentInstance;
    component.graphData = sampleGraphData;
    component.ngOnChanges({
      graphData: new SimpleChange(null, sampleGraphData, true),
    });
    fixture.detectChanges();

    const pointsA = (
      component as unknown as { points: { id: string; color: string; x: number; y: number }[] }
    ).points;
    expect(pointsA.length).toBe(sampleGraphData.nodes.length);

    const paletteSet = new Set<string>(CONSTELLATION_PALETTE);
    for (const pt of pointsA) {
      expect(paletteSet.has(pt.color)).toBeTrue();
    }

    // Rebuilding with identical graphData produces identical positions and colors.
    component.ngOnChanges({
      graphData: new SimpleChange(sampleGraphData, { ...sampleGraphData }, false),
    });
    const pointsB = (
      component as unknown as { points: { id: string; color: string; x: number; y: number }[] }
    ).points;
    expect(pointsB).toEqual(pointsA);
  });

  it('should respect prefers-reduced-motion: reduce and skip requestAnimationFrame loop', () => {
    const rafSpy = spyOn(window, 'requestAnimationFrame').and.returnValue(42);
    spyOn(window, 'matchMedia').and.returnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      onchange: null,
      addEventListener: jasmine.createSpy('addEventListener'),
      removeEventListener: jasmine.createSpy('removeEventListener'),
      addListener: jasmine.createSpy('addListener'),
      removeListener: jasmine.createSpy('removeListener'),
      dispatchEvent: () => false,
    } as unknown as MediaQueryList);

    fixture = TestBed.createComponent(ConstellationPreviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(rafSpy).not.toHaveBeenCalled();
  });

  it('should cancel requestAnimationFrame and disconnect ResizeObserver on destroy', () => {
    spyOn(window, 'requestAnimationFrame').and.returnValue(99);
    const cancelSpy = spyOn(window, 'cancelAnimationFrame');
    const disconnectSpy = jasmine.createSpy('disconnect');
    const observeSpy = jasmine.createSpy('observe');

    const originalResizeObserver = window.ResizeObserver;
    (window as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
      observe = observeSpy;
      unobserve = jasmine.createSpy('unobserve');
      disconnect = disconnectSpy;
    };

    try {
      spyOn(window, 'matchMedia').and.returnValue({
        matches: false,
        media: '(prefers-reduced-motion: reduce)',
        onchange: null,
        addEventListener: jasmine.createSpy('addEventListener'),
        removeEventListener: jasmine.createSpy('removeEventListener'),
        addListener: jasmine.createSpy('addListener'),
        removeListener: jasmine.createSpy('removeListener'),
        dispatchEvent: () => false,
      } as unknown as MediaQueryList);

      fixture = TestBed.createComponent(ConstellationPreviewComponent);
      component = fixture.componentInstance;
      fixture.detectChanges();

      expect(observeSpy).toHaveBeenCalled();

      fixture.destroy();

      expect(cancelSpy).toHaveBeenCalledWith(99);
      expect(disconnectSpy).toHaveBeenCalled();
    } finally {
      (window as unknown as { ResizeObserver: unknown }).ResizeObserver = originalResizeObserver;
    }
  });
});
