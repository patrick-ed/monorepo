import { ComponentFixture, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { Router } from '@angular/router';
import { NEVER, of, Subject, throwError } from 'rxjs';
import {
  Error as ResultError,
  Loading,
  Result,
  Status,
  Success,
} from '../../core/models/result.model';
import {
  Artist,
  ArtistDetails,
  Paging,
  TrackDetails,
  UserData,
  UserProfile,
} from '../../core/models/spotify.model';
import {
  ArtistGenreBatchProgress,
  ArtistGenresService,
} from '../../core/services/artist-genres.service';
import { ApiService } from '../../core/services/spotify/api.service';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { ProcessApi } from './api/process.api';
import { TrackProcessing } from './api/track-processing';
import { ProcessComponent } from './process.component';

function makeProfile(): UserProfile {
  return {
    id: 'user-1',
    display_name: 'Test Listener',
    email: 'listener@example.com',
    images: [],
    followers: { total: 42 },
    country: 'GB',
    product: 'premium',
  };
}

function makeArtist(id: string, name: string): Artist {
  return {
    id,
    name,
    href: `https://api.spotify.com/v1/artists/${id}`,
    external_urls: { spotify: `https://open.spotify.com/artist/${id}` },
    uri: `spotify:artist:${id}`,
    type: 'artist',
  };
}

function makeArtistDetails(id: string, name: string, genres: string[]): ArtistDetails {
  return {
    ...makeArtist(id, name),
    genres,
    popularity: 65,
    followers: { total: 10000 },
    images: [],
  };
}

function makeTrack(id: string, artists: Artist[]): TrackDetails {
  return {
    added_at: '2026-01-01T00:00:00Z',
    track: {
      id,
      name: `Track ${id}`,
      artists,
      album: {
        id: `album-${id}`,
        name: `Album ${id}`,
        images: [],
        release_date: '2026-01-01',
      },
      duration_ms: 210000,
      preview_url: null,
    },
  };
}

function makePaging<T>(items: T[], total = items.length, offset = 0, limit = 50): Paging<T> {
  return {
    items,
    total,
    limit,
    offset,
    href: 'https://api.spotify.com/v1/test',
    next: null,
    previous: null,
  };
}

describe('ProcessComponent', () => {
  let fixture: ComponentFixture<ProcessComponent>;
  let component: ProcessComponent;
  let routerSpy: jasmine.SpyObj<Router>;
  let processApiSpy: jasmine.SpyObj<ProcessApi>;
  let trackProcessingSpy: jasmine.SpyObj<TrackProcessing>;
  let artistGenresServiceSpy: jasmine.SpyObj<ArtistGenresService>;
  let generalUtilsSpy: jasmine.SpyObj<GeneralUtilsService>;
  let realTrackProcessing: TrackProcessing;
  const mockApiService = {} as ApiService;

  beforeEach(async () => {
    localStorage.setItem('access_token', 'test-token');

    realTrackProcessing = new TrackProcessing();
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);
    processApiSpy = jasmine.createSpyObj<ProcessApi>('ProcessApi', [
      'fetchUserProfile',
      'fetchUserTopTracks',
      'fetchUserTopArtists',
      'fetchUserSavedTracks',
    ]);
    trackProcessingSpy = jasmine.createSpyObj<TrackProcessing>('TrackProcessing', [
      'fetchArtistIdsByTrackDetails',
      'fetchArtistsByTrackDetails',
      'fetchArtistDetailsById',
      'condenseGenres',
      'prepareGenreData',
    ]);
    artistGenresServiceSpy = jasmine.createSpyObj<ArtistGenresService>('ArtistGenresService', [
      'fetchArtistGenresBatched',
    ]);
    generalUtilsSpy = jasmine.createSpyObj<GeneralUtilsService>('GeneralUtilsService', [
      'loadItemsFromLocalStorage',
      'saveItemsToLocalStorage',
    ]);

    generalUtilsSpy.loadItemsFromLocalStorage.and.returnValue(new ResultError('empty'));
    processApiSpy.fetchUserProfile.and.returnValue(NEVER);
    processApiSpy.fetchUserTopTracks.and.returnValue(NEVER);
    processApiSpy.fetchUserTopArtists.and.returnValue(NEVER);
    processApiSpy.fetchUserSavedTracks.and.returnValue(NEVER);

    trackProcessingSpy.fetchArtistIdsByTrackDetails.and.callFake((tracks) =>
      realTrackProcessing.fetchArtistIdsByTrackDetails(tracks)
    );
    trackProcessingSpy.fetchArtistsByTrackDetails.and.callFake((tracks) =>
      realTrackProcessing.fetchArtistsByTrackDetails(tracks)
    );
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(of(new Success([])));
    trackProcessingSpy.condenseGenres.and.callFake((artists) =>
      realTrackProcessing.condenseGenres(artists)
    );
    trackProcessingSpy.prepareGenreData.and.callFake((groups) =>
      realTrackProcessing.prepareGenreData(groups)
    );
    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(NEVER);

    await TestBed.configureTestingModule({
      imports: [ProcessComponent],
      providers: [
        { provide: Router, useValue: routerSpy },
        { provide: ApiService, useValue: mockApiService },
        { provide: ProcessApi, useValue: processApiSpy },
        { provide: TrackProcessing, useValue: trackProcessingSpy },
        { provide: ArtistGenresService, useValue: artistGenresServiceSpy },
        { provide: GeneralUtilsService, useValue: generalUtilsSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProcessComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.removeItem('access_token');
    fixture?.destroy();
  });

  function setupSuccessfulPrerequisites(options?: {
    savedTracks?: TrackDetails[];
    topArtists?: Artist[];
    topArtistDetails?: ArtistDetails[];
  }) {
    const artist1 = makeArtist('a1', 'Radiohead');
    const artist2 = makeArtist('a2', 'Portishead');
    const savedTracks = options?.savedTracks ?? [
      makeTrack('t1', [artist1]),
      makeTrack('t2', [artist2]),
    ];
    const topArtists = options?.topArtists ?? [];
    const topArtistDetails = options?.topArtistDetails ?? [];
    const profile = makeProfile();
    const topTracks = [makeTrack('top-1', [artist1])];

    processApiSpy.fetchUserProfile.and.returnValue(of(new Success(profile)));
    processApiSpy.fetchUserTopTracks.and.returnValue(of(new Success(makePaging(topTracks))));
    processApiSpy.fetchUserTopArtists.and.returnValue(of(new Success(makePaging(topArtists))));
    processApiSpy.fetchUserSavedTracks.and.returnValue(of(new Success(makePaging(savedTracks))));

    if (topArtists.length > 0) {
      trackProcessingSpy.fetchArtistDetailsById.and.returnValue(of(new Success(topArtistDetails)));
    }

    return { profile, topTracks, savedTracks, topArtists, topArtistDetails };
  }

  function getStepRows(targetFixture: ComponentFixture<ProcessComponent>): HTMLElement[] {
    return Array.from(targetFixture.nativeElement.querySelectorAll('.step-row')) as HTMLElement[];
  }

  it('should render the glowing overall percentage, subtitle, 5 balanced progress rows, and clean footer', () => {
    const el: HTMLElement = fixture.nativeElement;

    expect(component).toBeTruthy();
    expect(el.querySelector('.metric-hero')?.textContent?.trim()).toMatch(/^\d+%$/);
    expect(el.querySelector('.subtitle')?.textContent?.trim()).toBe('SYNCING SPOTIFY STATS');
    expect(el.querySelector('.disclaimer')?.textContent?.trim()).toBe('Please stay on this page');

    const stepNames = Array.from(el.querySelectorAll('.step-name')).map((node) =>
      node.textContent?.trim()
    );
    expect(stepNames).toEqual([
      'User Profile',
      'Top Tracks',
      'Top Artists',
      'Library Sync',
      'Genre Graph',
    ]);
    expect(el.querySelectorAll('.step-row').length).toBe(5);
  });

  it('should render FAILED status and error track class when a sync step errors', () => {
    processApiSpy.fetchUserSavedTracks.and.returnValue(of(new ResultError('Network error')));

    const errorFixture = TestBed.createComponent(ProcessComponent);
    errorFixture.detectChanges();

    const rows = getStepRows(errorFixture);
    const libraryRow = rows[3];
    expect(libraryRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
    expect(libraryRow.querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();

    errorFixture.destroy();
  });

  it('should mark profile, top tracks, and top artists rows as FAILED instead of stuck loading on error', () => {
    processApiSpy.fetchUserProfile.and.returnValue(of(new ResultError('Profile 500')));
    processApiSpy.fetchUserTopTracks.and.returnValue(of(new ResultError('Top tracks 500')));
    processApiSpy.fetchUserTopArtists.and.returnValue(of(new ResultError('Top artists 500')));

    const errorFixture = TestBed.createComponent(ProcessComponent);
    errorFixture.detectChanges();

    const rows = getStepRows(errorFixture);
    for (const index of [0, 1, 2]) {
      expect(rows[index].querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
      expect(rows[index].querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();
    }

    errorFixture.destroy();
  });

  it('should mark top artists row as FAILED when top artist details lookup errors', () => {
    processApiSpy.fetchUserTopArtists.and.returnValue(
      of(new Success(makePaging([makeArtist('a1', 'Radiohead')])))
    );
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(new ResultError('Spotify /artists error'))
    );

    const errorFixture = TestBed.createComponent(ProcessComponent);
    errorFixture.detectChanges();

    const topArtistsRow = getStepRows(errorFixture)[2];
    expect(topArtistsRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
    expect(topArtistsRow.querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();

    errorFixture.destroy();
  });

  it('should redirect to login when access_token is missing', () => {
    localStorage.removeItem('access_token');
    routerSpy.navigate.calls.reset();

    const unauthFixture = TestBed.createComponent(ProcessComponent);
    unauthFixture.detectChanges();

    expect(routerSpy.navigate).toHaveBeenCalledWith(['/']);
    unauthFixture.destroy();
  });

  it('should reflect loading and success progress classes on the 2px hairline tracks', () => {
    (component as unknown as { updateProgress: (id: string, status: Status, pct: number) => void })
      .updateProgress('profile', Status.SUCCESS, 100);
    fixture.detectChanges();

    const rows = getStepRows(fixture);
    expect(rows[0].querySelector('.progress-fill')?.classList.contains('success')).toBeTrue();
    expect(rows[1].querySelector('.progress-fill')?.classList.contains('loading')).toBeTrue();
  });

  it('should update graph progress per batch, skip Spotify fallback when backend resolves all artists, preserve backend genres over missing topArtist genres, persist data, and navigate to /dashboard', fakeAsync(() => {
    const artist1 = makeArtist('a1', 'Radiohead');
    const artist2 = makeArtist('a2', 'Portishead');
    const topArtistMissingGenres = {
      ...makeArtistDetails('a1', 'Radiohead', []),
      genres: undefined as unknown as string[],
    };

    const { savedTracks } = setupSuccessfulPrerequisites({
      savedTracks: [makeTrack('t1', [artist1]), makeTrack('t2', [artist2])],
      topArtists: [artist1],
      topArtistDetails: [topArtistMissingGenres],
    });

    const batchProgress$ = new Subject<ArtistGenreBatchProgress>();
    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(batchProgress$.asObservable());

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    expect(artistGenresServiceSpy.fetchArtistGenresBatched).toHaveBeenCalledTimes(1);
    expect(artistGenresServiceSpy.fetchArtistGenresBatched).toHaveBeenCalledWith([
      { id: 'a1', name: 'Radiohead' },
      { id: 'a2', name: 'Portishead' },
    ]);

    // Reset after top_artists completed so we strictly verify zero fallback calls in graph step
    trackProcessingSpy.fetchArtistDetailsById.calls.reset();

    let graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('5%');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('loading')).toBeTrue();

    // Batch 1 (50% -> scaled to 45%)
    batchProgress$.next({
      completedArtists: 1,
      totalArtists: 2,
      percentage: 50,
      genresByArtistId: { a1: ['alternative rock', 'art rock'] },
      failedBatches: 0,
      totalBatches: 2,
      done: false,
    });
    runFixture.detectChanges();

    graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('45%');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('loading')).toBeTrue();
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    // Batch 2 (100%, done=true)
    batchProgress$.next({
      completedArtists: 2,
      totalArtists: 2,
      percentage: 100,
      genresByArtistId: {
        a1: ['alternative rock', 'art rock'],
        a2: ['trip hop', 'electronic'],
      },
      failedBatches: 0,
      totalBatches: 2,
      done: true,
    });
    batchProgress$.complete();
    runFixture.detectChanges();

    // Zero Spotify /artists fallback calls when backend resolved every artist
    expect(trackProcessingSpy.fetchArtistDetailsById).not.toHaveBeenCalled();

    graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('100%');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('success')).toBeTrue();

    // Verify all 4 localStorage keys were persisted with expected shapes
    const saveCalls = generalUtilsSpy.saveItemsToLocalStorage.calls.allArgs();
    const savedByKey = new Map(saveCalls.map(([key, value]) => [key, value]));

    expect(savedByKey.has('userData')).toBeTrue();
    expect(savedByKey.has('savedTracks')).toBeTrue();
    expect(savedByKey.has('genreGraphData')).toBeTrue();
    expect(savedByKey.has('artistGenres')).toBeTrue();

    expect(savedByKey.get('savedTracks')).toEqual(savedTracks);
    expect(savedByKey.get('artistGenres')).toEqual([
      { id: 'a1', name: 'Radiohead', genres: ['alternative rock', 'art rock'] },
      { id: 'a2', name: 'Portishead', genres: ['trip hop', 'electronic'] },
    ]);

    const savedUserData = (savedByKey.get('userData') as UserData[])[0];
    expect(savedUserData.genreGraphData.nodes.map((n) => n.id).sort()).toEqual([
      'alternative rock',
      'art rock',
      'electronic',
      'trip hop',
    ]);
    expect(savedUserData.genreGraphData.links.length).toBe(2);
    expect((savedUserData.topArtists[0] as ArtistDetails).genres).toEqual([
      'alternative rock',
      'art rock',
    ]);

    tick(799);
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    tick(1);
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);

    runFixture.destroy();
  }));

  it('should lazily call Spotify fallback ONLY for missed artist IDs, safely treat missing genres as [], and build graph', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [
        makeTrack('t1', [makeArtist('a1', 'Radiohead')]),
        makeTrack('t2', [makeArtist('a2', 'Obscure Artist')]),
      ],
      topArtists: [],
    });

    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(
      of({
        completedArtists: 2,
        totalArtists: 2,
        percentage: 100,
        genresByArtistId: {
          a1: ['alternative rock', 'art rock'],
          a2: [],
        },
        failedBatches: 0,
        totalBatches: 1,
        done: true,
      })
    );

    const spotifyArtistWithoutGenres = {
      ...makeArtistDetails('a2', 'Obscure Artist', []),
      genres: undefined as unknown as string[],
    };
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(new Loading(), new Success([spotifyArtistWithoutGenres]))
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    expect(trackProcessingSpy.fetchArtistDetailsById).toHaveBeenCalledTimes(1);
    const [calledApi, calledIds] = trackProcessingSpy.fetchArtistDetailsById.calls.mostRecent().args;
    expect(calledApi).toBe(mockApiService);
    expect(Array.from(calledIds)).toEqual(['a2']);

    const graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('100%');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('success')).toBeTrue();

    const savedByKey = new Map(
      generalUtilsSpy.saveItemsToLocalStorage.calls.allArgs().map(([key, value]) => [key, value])
    );
    expect(savedByKey.get('artistGenres')).toEqual([
      { id: 'a1', name: 'Radiohead', genres: ['alternative rock', 'art rock'] },
    ]);

    tick(800);
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);

    runFixture.destroy();
  }));

  it('should merge genres returned by lazy Spotify fallback with backend genres for missed artists', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [
        makeTrack('t1', [makeArtist('a1', 'Radiohead')]),
        makeTrack('t2', [makeArtist('a2', 'Slowdive')]),
      ],
      topArtists: [],
    });

    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(
      of({
        completedArtists: 2,
        totalArtists: 2,
        percentage: 100,
        genresByArtistId: {
          a1: ['alternative rock', 'art rock'],
          a2: [],
        },
        failedBatches: 0,
        totalBatches: 1,
        done: true,
      })
    );

    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(new Success([makeArtistDetails('a2', 'Slowdive', ['shoegaze', 'dream pop'])]))
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    expect(trackProcessingSpy.fetchArtistDetailsById).toHaveBeenCalledTimes(1);
    const [, calledIds] = trackProcessingSpy.fetchArtistDetailsById.calls.mostRecent().args;
    expect(Array.from(calledIds)).toEqual(['a2']);

    const savedByKey = new Map(
      generalUtilsSpy.saveItemsToLocalStorage.calls.allArgs().map(([key, value]) => [key, value])
    );
    expect(savedByKey.get('artistGenres')).toEqual([
      { id: 'a1', name: 'Radiohead', genres: ['alternative rock', 'art rock'] },
      { id: 'a2', name: 'Slowdive', genres: ['shoegaze', 'dream pop'] },
    ]);

    const savedUserData = (savedByKey.get('userData') as UserData[])[0];
    expect(savedUserData.genreGraphData.nodes.map((n) => n.id).sort()).toEqual([
      'alternative rock',
      'art rock',
      'dream pop',
      'shoegaze',
    ]);
    expect(savedUserData.genreGraphData.links.length).toBe(2);

    tick(800);
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);

    runFixture.destroy();
  }));

  it('should complete with partial graph and never get stuck when 1 of 2 backend batches fails even if Spotify fallback errors', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [
        makeTrack('t1', [makeArtist('a1', 'Radiohead')]),
        makeTrack('t2', [makeArtist('a2', 'Portishead')]),
      ],
      topArtists: [],
    });

    const batchProgress$ = new Subject<ArtistGenreBatchProgress>();
    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(batchProgress$.asObservable());
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(new ResultError('Spotify fallback rate-limited'))
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    batchProgress$.next({
      completedArtists: 1,
      totalArtists: 2,
      percentage: 50,
      genresByArtistId: { a1: ['alternative rock', 'art rock'] },
      failedBatches: 0,
      totalBatches: 2,
      done: false,
    });
    batchProgress$.next({
      completedArtists: 2,
      totalArtists: 2,
      percentage: 100,
      genresByArtistId: { a1: ['alternative rock', 'art rock'], a2: [] },
      failedBatches: 1,
      totalBatches: 2,
      done: true,
    });
    batchProgress$.complete();
    runFixture.detectChanges();

    expect(trackProcessingSpy.fetchArtistDetailsById).toHaveBeenCalledTimes(1);
    const [, fallbackIds] = trackProcessingSpy.fetchArtistDetailsById.calls.mostRecent().args;
    expect(Array.from(fallbackIds)).toEqual(['a2']);

    const graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('100%');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('success')).toBeTrue();

    const savedByKey = new Map(
      generalUtilsSpy.saveItemsToLocalStorage.calls.allArgs().map(([key, value]) => [key, value])
    );
    expect(savedByKey.get('artistGenres')).toEqual([
      { id: 'a1', name: 'Radiohead', genres: ['alternative rock', 'art rock'] },
    ]);

    tick(800);
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);

    runFixture.destroy();
  }));

  it('should render FAILED on graph step and not navigate on total outage when all backend batches fail and Spotify fallback errors', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [
        makeTrack('t1', [makeArtist('a1', 'Radiohead')]),
        makeTrack('t2', [makeArtist('a2', 'Portishead')]),
      ],
      topArtists: [],
    });

    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(
      of({
        completedArtists: 2,
        totalArtists: 2,
        percentage: 100,
        genresByArtistId: { a1: [], a2: [] },
        failedBatches: 2,
        totalBatches: 2,
        done: true,
      })
    );
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(new ResultError('Spotify unavailable'))
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    const graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();
    expect(generalUtilsSpy.saveItemsToLocalStorage).not.toHaveBeenCalled();

    tick(1000);
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    runFixture.destroy();
  }));

  it('should render FAILED on graph step and not navigate on total outage when all backend batches fail and Spotify fallback returns empty genres', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [
        makeTrack('t1', [makeArtist('a1', 'Radiohead')]),
        makeTrack('t2', [makeArtist('a2', 'Portishead')]),
      ],
      topArtists: [],
    });

    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(
      of({
        completedArtists: 2,
        totalArtists: 2,
        percentage: 100,
        genresByArtistId: { a1: [], a2: [] },
        failedBatches: 2,
        totalBatches: 2,
        done: true,
      })
    );
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(
        new Success([
          { ...makeArtistDetails('a1', 'Radiohead', []), genres: undefined as unknown as string[] },
          makeArtistDetails('a2', 'Portishead', []),
        ])
      )
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    const graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();
    expect(generalUtilsSpy.saveItemsToLocalStorage).not.toHaveBeenCalled();

    tick(1000);
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    runFixture.destroy();
  }));

  it('should recover when all backend batches fail if Spotify fallback returns usable genres', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [makeTrack('t1', [makeArtist('a1', 'Radiohead')])],
      topArtists: [],
    });

    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(
      of({
        completedArtists: 1,
        totalArtists: 1,
        percentage: 100,
        genresByArtistId: { a1: [] },
        failedBatches: 1,
        totalBatches: 1,
        done: true,
      })
    );
    trackProcessingSpy.fetchArtistDetailsById.and.returnValue(
      of(new Success([makeArtistDetails('a1', 'Radiohead', ['alternative rock', 'art rock'])]))
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    const graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('100%');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('success')).toBeTrue();

    tick(800);
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/dashboard']);

    runFixture.destroy();
  }));

  it('should render FAILED on graph step when ArtistGenresService throws an observable error', fakeAsync(() => {
    setupSuccessfulPrerequisites({
      savedTracks: [makeTrack('t1', [makeArtist('a1', 'Radiohead')])],
      topArtists: [],
    });

    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(
      throwError(() => new Error('Unexpected stream failure'))
    );

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    const graphRow = getStepRows(runFixture)[4];
    expect(graphRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
    expect(graphRow.querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();
    expect(generalUtilsSpy.saveItemsToLocalStorage).not.toHaveBeenCalled();

    tick(1000);
    expect(routerSpy.navigate).not.toHaveBeenCalled();

    runFixture.destroy();
  }));

  it('should run final aggregation at most once even if an upstream stream re-emits', () => {
    const profile$ = new Subject<Result<UserProfile>>();
    setupSuccessfulPrerequisites({
      savedTracks: [makeTrack('t1', [makeArtist('a1', 'Radiohead')])],
      topArtists: [],
    });
    processApiSpy.fetchUserProfile.and.returnValue(profile$.asObservable());
    artistGenresServiceSpy.fetchArtistGenresBatched.and.returnValue(NEVER);

    const runFixture = TestBed.createComponent(ProcessComponent);
    runFixture.detectChanges();

    profile$.next(new Success(makeProfile()));
    profile$.next(new Success(makeProfile()));

    expect(artistGenresServiceSpy.fetchArtistGenresBatched).toHaveBeenCalledTimes(1);

    runFixture.destroy();
  });
});
