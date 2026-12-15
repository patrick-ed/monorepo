import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { GenreGraphData } from '../../core/d3/interfaces';
import { Error as ResultError, Success } from '../../core/models/result.model';
import { UserData } from '../../core/models/spotify.model';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { CONSTELLATION_PALETTE } from '../../shared/components/constellation-preview/constellation-preview.component';
import {
  EnrichedGenreLink,
  EnrichedGenreNode,
  FORCE_GRAPH_FACTORY,
  GenreGraphComponent,
} from './genre-graph.component';

interface MockForceGraph {
  width: jasmine.Spy;
  height: jasmine.Spy;
  backgroundColor: jasmine.Spy;
  showNavInfo: jasmine.Spy;
  enableNodeDrag: jasmine.Spy;
  nodeVal: jasmine.Spy;
  nodeRelSize: jasmine.Spy;
  nodeResolution: jasmine.Spy;
  nodeOpacity: jasmine.Spy;
  nodeColor: jasmine.Spy;
  nodeThreeObjectExtend: jasmine.Spy;
  nodeThreeObject: jasmine.Spy;
  linkColor: jasmine.Spy;
  linkWidth: jasmine.Spy;
  linkOpacity: jasmine.Spy;
  onNodeClick: jasmine.Spy;
  onNodeHover: jasmine.Spy;
  onBackgroundClick: jasmine.Spy;
  onEngineStop: jasmine.Spy;
  graphData: jasmine.Spy;
  cameraPosition: jasmine.Spy;
  zoomToFit: jasmine.Spy;
  pauseAnimation: jasmine.Spy;
  renderer: jasmine.Spy;
  _destructor: jasmine.Spy;
  _rendererInstance: {
    dispose: jasmine.Spy;
    forceContextLoss: jasmine.Spy;
  };
  _callbacks: {
    onNodeClick?: (node: EnrichedGenreNode) => void;
    onNodeHover?: (node: EnrichedGenreNode | null) => void;
    onBackgroundClick?: () => void;
    onEngineStop?: () => void;
  };
}

function createMockForceGraph(): MockForceGraph {
  const rendererInstance = {
    dispose: jasmine.createSpy('renderer.dispose'),
    forceContextLoss: jasmine.createSpy('renderer.forceContextLoss'),
  };
  const callbacks: MockForceGraph['_callbacks'] = {};

  const mock = {} as MockForceGraph;
  mock._rendererInstance = rendererInstance;
  mock._callbacks = callbacks;

  const chainableMethods: (keyof MockForceGraph)[] = [
    'width',
    'height',
    'backgroundColor',
    'showNavInfo',
    'enableNodeDrag',
    'nodeVal',
    'nodeRelSize',
    'nodeResolution',
    'nodeOpacity',
    'nodeColor',
    'nodeThreeObjectExtend',
    'nodeThreeObject',
    'linkColor',
    'linkWidth',
    'linkOpacity',
    'graphData',
    'cameraPosition',
    'zoomToFit',
    'pauseAnimation',
  ];

  for (const method of chainableMethods) {
    (mock[method] as unknown) = jasmine.createSpy(method).and.returnValue(mock);
  }

  mock.onNodeClick = jasmine
    .createSpy('onNodeClick')
    .and.callFake((cb: (node: EnrichedGenreNode) => void) => {
      callbacks.onNodeClick = cb;
      return mock;
    });
  mock.onNodeHover = jasmine
    .createSpy('onNodeHover')
    .and.callFake((cb: (node: EnrichedGenreNode | null) => void) => {
      callbacks.onNodeHover = cb;
      return mock;
    });
  mock.onBackgroundClick = jasmine
    .createSpy('onBackgroundClick')
    .and.callFake((cb: () => void) => {
      callbacks.onBackgroundClick = cb;
      return mock;
    });
  mock.onEngineStop = jasmine
    .createSpy('onEngineStop')
    .and.callFake((cb: () => void) => {
      callbacks.onEngineStop = cb;
      return mock;
    });
  mock.renderer = jasmine
    .createSpy('renderer')
    .and.returnValue(rendererInstance);
  mock._destructor = jasmine.createSpy('_destructor');

  return mock;
}

describe('GenreGraphComponent', () => {
  let fixture: ComponentFixture<GenreGraphComponent>;
  let component: GenreGraphComponent;
  let mockGraph: MockForceGraph;
  let mockFactory: jasmine.Spy;
  let routerSpy: jasmine.SpyObj<Router>;
  let generalUtilsSpy: jasmine.SpyObj<GeneralUtilsService>;
  let queryParams$: BehaviorSubject<Record<string, string>>;

  const sampleGraphData: GenreGraphData = {
    nodes: [
      { id: 'indie rock' },
      { id: 'dream pop' },
      { id: 'shoegaze' },
      { id: 'alternative rock' },
      { id: 'synthwave' },
      { id: 'ambient techno' },
    ],
    links: [
      { source: 'indie rock', target: 'dream pop', lineWeight: 2 },
      { source: 'indie rock', target: 'shoegaze', lineWeight: 1.5 },
      { source: 'indie rock', target: 'alternative rock', lineWeight: 2 },
      { source: 'dream pop', target: 'shoegaze', lineWeight: 1 },
      { source: 'synthwave', target: 'ambient techno', lineWeight: 2 },
    ],
  };

  const sampleUserData = {
    userProfile: {
      id: 'u1',
      display_name: 'Patrick',
      email: 'p@example.com',
      images: [],
      followers: { total: 10 },
      country: 'US',
      product: 'premium',
    },
    topTracks: [],
    topArtists: [
      {
        id: 'a1',
        name: 'Tame Impala',
        href: '',
        external_urls: { spotify: '' },
        uri: '',
        type: 'artist',
        genres: ['indie rock', 'neo-psychedelia'],
      },
      {
        id: 'a2',
        name: 'Arctic Monkeys',
        href: '',
        external_urls: { spotify: '' },
        uri: '',
        type: 'artist',
        genres: ['Indie Rock', 'garage rock'],
      },
      {
        // Artist without genres field (strict TS Artist shape) to test defensive handling
        id: 'a3',
        name: 'Unknown Genre Artist',
        href: '',
        external_urls: { spotify: '' },
        uri: '',
        type: 'artist',
      },
    ],
    genreGraphData: sampleGraphData,
  } as unknown as UserData;

  function configureTestingModule(
    graphData: GenreGraphData | null = sampleGraphData,
    userData: UserData | null = sampleUserData,
    initialQueryParams: Record<string, string> = {}
  ): void {
    mockGraph = createMockForceGraph();
    mockFactory = jasmine
      .createSpy('forceGraphFactory')
      .and.returnValue(mockGraph);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);
    generalUtilsSpy = jasmine.createSpyObj<GeneralUtilsService>(
      'GeneralUtilsService',
      ['loadItemsFromLocalStorage']
    );
    queryParams$ = new BehaviorSubject<Record<string, string>>(
      initialQueryParams
    );

    generalUtilsSpy.loadItemsFromLocalStorage.and.callFake(
      (<T>(key: string) => {
        if (key === 'genreGraphData') {
          return (
            graphData
              ? new Success([graphData])
              : new ResultError('missing genreGraphData')
          ) as unknown as Success<T[]>;
        }
        if (key === 'userData') {
          return (
            userData
              ? new Success([userData])
              : new ResultError('missing userData')
          ) as unknown as Success<T[]>;
        }
        return new ResultError(`unknown key: ${key}`);
      }) as typeof generalUtilsSpy.loadItemsFromLocalStorage
    );

    TestBed.configureTestingModule({
      imports: [GenreGraphComponent],
      providers: [
        { provide: Router, useValue: routerSpy },
        {
          provide: ActivatedRoute,
          useValue: { queryParams: queryParams$.asObservable() },
        },
        { provide: GeneralUtilsService, useValue: generalUtilsSpy },
        { provide: FORCE_GRAPH_FACTORY, useValue: mockFactory },
      ],
    });
  }

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('should compute degrees, hub sizing, and deterministic cluster colors from CONSTELLATION_PALETTE', () => {
    configureTestingModule();
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.hasGraphData).toBeTrue();
    expect(component.nodeCount).toBe(6);
    expect(component.linkCount).toBe(5);
    expect(mockFactory).toHaveBeenCalledTimes(1);
    expect(mockGraph.backgroundColor).toHaveBeenCalledWith('#040406');

    const indieRock = component.nodeMap.get('indie rock')!;
    const dreamPop = component.nodeMap.get('dream pop')!;
    const synthwave = component.nodeMap.get('synthwave')!;
    const ambientTechno = component.nodeMap.get('ambient techno')!;

    expect(indieRock.degree).toBe(3);
    expect(dreamPop.degree).toBe(2);
    expect(synthwave.degree).toBe(1);
    expect(indieRock.val).toBeGreaterThan(dreamPop.val);
    expect(dreamPop.val).toBeGreaterThan(synthwave.val);

    // Connected components share cluster colors, distinct components get distinct colors.
    expect(indieRock.color).toBe(dreamPop.color);
    expect(synthwave.color).toBe(ambientTechno.color);
    expect(indieRock.color).not.toBe(synthwave.color);

    const palette = new Set<string>(CONSTELLATION_PALETTE);
    for (const node of component.nodes) {
      expect(palette.has(node.color)).toBeTrue();
    }
  });

  it('should handle missing genreGraphData gracefully without crashing', () => {
    configureTestingModule(null, null);
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    expect(component.hasGraphData).toBeFalse();
    expect(mockFactory).not.toHaveBeenCalled();

    const emptyEl: HTMLElement | null =
      fixture.nativeElement.querySelector('.empty-state');
    expect(emptyEl).not.toBeNull();
  });

  it('should filter genres live on search and select top match on Enter', () => {
    configureTestingModule();
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const input: HTMLInputElement =
      fixture.nativeElement.querySelector('.search-input');
    input.value = 'indie';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(component.searchResults.length).toBe(1);
    expect(component.searchResults[0].id).toBe('indie rock');

    component.onSearchEnter();
    fixture.detectChanges();

    expect(component.selectedNode?.id).toBe('indie rock');
    expect(mockGraph.cameraPosition).toHaveBeenCalled();
  });

  it('should populate inspector with sorted neighbors and matching artists defensively', () => {
    configureTestingModule();
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const indieRock = component.nodeMap.get('indie rock')!;
    component.selectNode(indieRock, true);
    fixture.detectChanges();

    expect(component.selectedNode?.id).toBe('indie rock');
    expect(component.selectedNeighbors.map((n) => n.id)).toEqual([
      'dream pop',
      'shoegaze',
      'alternative rock',
    ]);
    expect(component.matchingArtists).toEqual([
      'Tame Impala',
      'Arctic Monkeys',
    ]);

    const inspector: HTMLElement | null =
      fixture.nativeElement.querySelector('.hud-inspector');
    expect(inspector).not.toBeNull();
    expect(inspector!.textContent).toContain('indie rock');
    expect(inspector!.textContent).toContain('3 connections');
    expect(inspector!.textContent).toContain('Tame Impala · Arctic Monkeys');

    // Clicking a neighbor pill jumps inspector and camera to that neighbor.
    const neighborPills: NodeListOf<HTMLButtonElement> =
      fixture.nativeElement.querySelectorAll('.neighbor-pill');
    expect(neighborPills.length).toBe(3);
    neighborPills[0].click();
    fixture.detectChanges();

    expect(component.selectedNode?.id).toBe('dream pop');
  });

  it('should show smart labels only for focused node and its direct neighbors', () => {
    configureTestingModule();
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const synthwave = component.nodeMap.get('synthwave')!;
    component.selectNode(synthwave, false);

    expect(component.shouldShowLabel('synthwave')).toBeTrue();
    expect(component.shouldShowLabel('ambient techno')).toBeTrue();
    expect(component.shouldShowLabel('indie rock')).toBeFalse();
  });

  it('should auto-select and fly camera when deep-linked via ?genre query param', () => {
    configureTestingModule(sampleGraphData, sampleUserData, {
      genre: 'shoegaze',
    });
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    const shoegaze = component.nodeMap.get('shoegaze')!;
    shoegaze.x = 20;
    shoegaze.y = 10;
    shoegaze.z = -15;

    mockGraph._callbacks.onEngineStop?.();
    fixture.detectChanges();

    expect(component.selectedNode?.id).toBe('shoegaze');
    expect(mockGraph.cameraPosition).toHaveBeenCalled();
  });

  it('should navigate to /dashboard on Back button click and reset camera on Reset', () => {
    configureTestingModule();
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    component.selectNode(component.nodeMap.get('indie rock')!, false);
    fixture.detectChanges();

    const resetBtn: HTMLButtonElement =
      fixture.nativeElement.querySelector('.reset-btn');
    resetBtn.click();
    fixture.detectChanges();

    expect(component.selectedNode).toBeNull();
    expect(mockGraph.zoomToFit).toHaveBeenCalled();

    const backBtn: HTMLButtonElement =
      fixture.nativeElement.querySelector('.back-btn');
    backBtn.click();

    expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);
  });

  it('should pause animation, dispose WebGL renderer, and remove resize listener on destroy', () => {
    const removeListenerSpy = spyOn(window, 'removeEventListener').and.callThrough();

    configureTestingModule();
    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    fixture.destroy();

    expect(mockGraph.pauseAnimation).toHaveBeenCalled();
    expect(mockGraph._rendererInstance.dispose).toHaveBeenCalled();
    expect(mockGraph._destructor).toHaveBeenCalled();
    expect(removeListenerSpy).toHaveBeenCalledWith(
      'resize',
      jasmine.any(Function)
    );
  });

  it('should display deduplicated correlated library tracks for the selected genre', () => {
    configureTestingModule();
    generalUtilsSpy.loadItemsFromLocalStorage.and.callFake(((key: string) => {
      if (key === 'genreGraphData') {
        return new Success([sampleGraphData]);
      }
      if (key === 'artistGenres') {
        return new Success([
          { id: 'a-lib', name: 'Dr. Dre', genres: ['indie rock'] },
        ]);
      }
      if (key === 'savedTracks') {
        return new Success([
          {
            added_at: '',
            track: {
              id: 'tr-1',
              name: 'Still D.R.E.',
              artists: [{ id: 'a-lib', name: 'Dr. Dre' }],
              duration_ms: 270000,
            },
          },
          {
            added_at: '',
            track: {
              id: 'tr-1',
              name: 'Still D.R.E.',
              artists: [{ id: 'a-lib', name: 'Dr. Dre' }],
              duration_ms: 270000,
            },
          },
        ]);
      }
      if (key === 'userData') {
        return new Success([
          {
            topArtists: [],
            topTracks: [
              {
                id: 'tr-2',
                name: 'Forgot About Dre',
                artists: [{ id: 'a-lib', name: 'Dr. Dre' }],
                duration_ms: 222000,
              },
            ],
            genreGraphData: sampleGraphData,
          } as unknown as UserData,
        ]);
      }
      return new ResultError('missing');
    }) as typeof generalUtilsSpy.loadItemsFromLocalStorage);

    fixture = TestBed.createComponent(GenreGraphComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();

    component.selectNode(component.nodeMap.get('indie rock')!, false);
    fixture.detectChanges();

    expect(component.matchingTracks.length).toBe(2);
    expect(component.matchingTracks[0]).toEqual({
      id: 'tr-1',
      title: 'Still D.R.E.',
      artists: 'Dr. Dre',
      duration: '4:30',
    });
    expect(component.matchingTracks[1].duration).toBe('3:42');

    const rows = fixture.nativeElement.querySelectorAll('.track-row');
    expect(rows.length).toBe(2);
    expect(
      fixture.nativeElement.querySelector('.inspector-meta')?.textContent
    ).toContain('2 tracks');

    component.clearSelection();
    expect(component.matchingTracks).toEqual([]);
  });
});
