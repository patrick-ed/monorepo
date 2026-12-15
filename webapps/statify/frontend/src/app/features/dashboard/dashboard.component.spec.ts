import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { GenreGraphData } from '../../core/d3/interfaces';
import { Error as ResultError, Success } from '../../core/models/result.model';
import { TrackDetails, UserData } from '../../core/models/spotify.model';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import {
  CONSTELLATION_PALETTE,
  ConstellationPreviewComponent,
} from '../../shared/components/constellation-preview/constellation-preview.component';
import { DashboardComponent } from './dashboard.component';

describe('DashboardComponent', () => {
  let fixture: ComponentFixture<DashboardComponent>;
  let component: DashboardComponent;
  let routerSpy: jasmine.SpyObj<Router>;
  let generalUtilsSpy: jasmine.SpyObj<GeneralUtilsService>;

  const sampleGraphData: GenreGraphData = {
    nodes: [
      { id: 'indie rock' },
      { id: 'alternative rock' },
      { id: 'dream pop' },
      { id: 'uk garage' },
    ],
    links: [
      { source: 'indie rock', target: 'alternative rock', lineWeight: 2 },
      { source: 'indie rock', target: 'dream pop', lineWeight: 1 },
      { source: 'alternative rock', target: 'dream pop', lineWeight: 1 },
    ],
  };

  const sampleUserData: UserData = {
    userProfile: {
      id: 'user-1',
      display_name: 'Patrick',
      email: 'private-secret@example.com',
      images: [],
      followers: { total: 20 },
      country: 'GB',
      product: 'premium',
    },
    topArtists: [
      {
        id: 'a1',
        name: 'Radiohead',
        href: '',
        external_urls: { spotify: '' },
        uri: '',
        type: 'artist',
        genres: ['alternative rock', 'art rock'],
      } as unknown as UserData['topArtists'][number],
      {
        id: 'a2',
        name: 'Untitled Artist',
        href: '',
        external_urls: { spotify: '' },
        uri: '',
        type: 'artist',
      },
    ],
    // Mix a flat Spotify /me/top/tracks object and a wrapped TrackDetails object.
    topTracks: [
      {
        id: 't1',
        name: 'Weird Fishes/Arpeggi',
        artists: [{ id: 'a1', name: 'Radiohead' }],
        duration_ms: 318000,
      } as unknown as TrackDetails,
      {
        added_at: '2026-01-01T00:00:00Z',
        track: {
          id: 't2',
          name: 'Delilah (pull me out of this)',
          artists: [
            {
              id: 'a3',
              name: 'Fred again..',
              href: '',
              external_urls: { spotify: '' },
              uri: '',
              type: 'artist',
            },
          ],
          album: { id: 'al1', name: 'Actual Life 3', images: [], release_date: '2022-10-28' },
          duration_ms: 250000,
          preview_url: null,
        },
      },
    ],
    genreGraphData: sampleGraphData,
  };

  const sampleSavedTracks: TrackDetails[] = Array.from({ length: 3 }, (_, idx) => ({
    added_at: '2026-01-01T00:00:00Z',
    track: {
      id: `s-${idx}`,
      name: `Saved ${idx}`,
      artists: [],
      album: { id: 'al', name: 'Album', images: [], release_date: '2025-01-01' },
      duration_ms: 180000,
      preview_url: null,
    },
  }));

  beforeEach(async () => {
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);
    generalUtilsSpy = jasmine.createSpyObj<GeneralUtilsService>('GeneralUtilsService', [
      'loadItemsFromLocalStorage',
    ]);

    generalUtilsSpy.loadItemsFromLocalStorage.and.callFake((key: string) => {
      if (key === 'userData') {
        return new Success([sampleUserData]) as never;
      }
      if (key === 'savedTracks') {
        return new Success(sampleSavedTracks) as never;
      }
      return new ResultError('not found') as never;
    });

    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        { provide: Router, useValue: routerSpy },
        { provide: GeneralUtilsService, useValue: generalUtilsSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('should render quiet profile header without exposing raw user email', () => {
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('.display-name')?.textContent?.trim()).toBe('Patrick');
    expect(el.querySelector('.avatar-initial')?.textContent?.trim()).toBe('P');
    expect(el.querySelector('.profile-summary')?.textContent).toContain('3 tracks');
    expect(el.querySelector('.profile-summary')?.textContent).toContain('4 genres');
    expect(el.querySelector('.profile-summary')?.textContent).toContain('20 followers');
    expect(el.textContent).not.toContain('private-secret@example.com');
  });

  it('should pass graphData, opacity, and scale to ConstellationPreviewComponent and navigate to /genreGraph on click', () => {
    const previewDebug = fixture.debugElement.query(By.directive(ConstellationPreviewComponent));
    expect(previewDebug).not.toBeNull();
    const preview = previewDebug.componentInstance as ConstellationPreviewComponent;
    expect(preview.graphData).toEqual(sampleGraphData);
    expect(preview.opacity).toBeCloseTo(0.82, 2);
    expect(preview.scale).toBeCloseTo(0.9, 2);

    const previewCard: HTMLElement = fixture.nativeElement.querySelector('.preview-card');
    previewCard.click();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/genreGraph']);
  });

  it('should navigate to /process when clicking Re-sync and /genreGraph when clicking Open 3D Graph', () => {
    const resyncBtn: HTMLButtonElement = fixture.nativeElement.querySelector('.resync-btn');
    resyncBtn.click();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/process']);

    const graphCta: HTMLButtonElement = fixture.nativeElement.querySelector('.graph-cta');
    graphCta.click();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/genreGraph']);
  });

  it('should render Top Artists with defensive genre reading and deep-link to /genreGraph?genre=...', () => {
    const el: HTMLElement = fixture.nativeElement;
    const rows = Array.from(el.querySelectorAll('.list-row')) as HTMLElement[];

    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Radiohead');
    expect(rows[0].textContent).toContain('alternative rock');
    expect(rows[1].textContent).toContain('Untitled Artist');
    expect(rows[1].querySelector('.genre-link')).toBeNull();

    const genreLink: HTMLButtonElement = rows[0].querySelector('.genre-link')!;
    genreLink.click();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/genreGraph'], {
      queryParams: { genre: 'alternative rock' },
    });
  });

  it('should switch to Top Tracks tab and support both flat and wrapped track shapes with m:ss duration', () => {
    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.tab-btn')) as HTMLButtonElement[];
    tabs[1].click();
    fixture.detectChanges();

    expect(component.activeTab).toBe('tracks');
    const rows = Array.from(fixture.nativeElement.querySelectorAll('.list-row')) as HTMLElement[];
    expect(rows.length).toBe(2);

    expect(rows[0].textContent).toContain('Weird Fishes/Arpeggi');
    expect(rows[0].textContent).toContain('Radiohead');
    expect(rows[0].querySelector('.row-duration')?.textContent?.trim()).toBe('5:18');

    expect(rows[1].textContent).toContain('Delilah (pull me out of this)');
    expect(rows[1].textContent).toContain('Fred again..');
    expect(rows[1].querySelector('.row-duration')?.textContent?.trim()).toBe('4:10');
  });

  it('should switch to Top Genres tab, rank by graph degree with palette colors, and deep-link on click', () => {
    const tabs = Array.from(fixture.nativeElement.querySelectorAll('.tab-btn')) as HTMLButtonElement[];
    tabs[2].click();
    fixture.detectChanges();

    expect(component.activeTab).toBe('genres');
    const genreBtns = Array.from(
      fixture.nativeElement.querySelectorAll('.genre-row-btn')
    ) as HTMLButtonElement[];
    expect(genreBtns.length).toBe(4);
    expect(component.topGenres[0].degree).toBe(2);
    expect(component.topGenres[3].id).toBe('uk garage');
    expect(component.topGenres[3].degree).toBe(0);

    const paletteSet = new Set<string>(CONSTELLATION_PALETTE);
    for (const genre of component.topGenres) {
      expect(paletteSet.has(genre.color)).toBeTrue();
    }

    genreBtns[0].click();
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/genreGraph'], {
      queryParams: { genre: component.topGenres[0].id },
    });
  });
});
