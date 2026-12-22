import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ArtistGenreBatchProgress,
  ArtistGenreQuery,
  ArtistGenresService,
} from './artist-genres.service';

describe('ArtistGenresService', () => {
  let service: ArtistGenresService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(ArtistGenresService);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    localStorage.removeItem('access_token');
    httpTesting.verify();
  });

  it('should immediately emit done=true with 100% and make 0 HTTP calls for empty input', () => {
    const emissions: ArtistGenreBatchProgress[] = [];
    let completed = false;

    service.fetchArtistGenresBatched([]).subscribe({
      next: (progress) => emissions.push(progress),
      complete: () => {
        completed = true;
      },
    });

    httpTesting.expectNone('/api/v1/artist-genres');
    expect(completed).toBeTrue();
    expect(emissions).toEqual([
      {
        completedArtists: 0,
        totalArtists: 0,
        percentage: 100,
        genresByArtistId: {},
        failedBatches: 0,
        totalBatches: 0,
        done: true,
      },
    ]);
  });

  it('should filter out blank IDs and blank-only artist names and emit done=true with 0 HTTP calls when none remain', () => {
    const emissions: ArtistGenreBatchProgress[] = [];

    service
      .fetchArtistGenresBatched([
        { id: '', name: 'No Id' },
        { id: '   ', name: 'Whitespace Id' },
        { id: 'a1', name: '   ' },
      ])
      .subscribe((progress) => emissions.push(progress));

    httpTesting.expectNone('/api/v1/artist-genres');
    expect(emissions).toEqual([
      {
        completedArtists: 0,
        totalArtists: 0,
        percentage: 100,
        genresByArtistId: {},
        failedBatches: 0,
        totalBatches: 0,
        done: true,
      },
    ]);
  });

  it('should deduplicate repeated artist IDs keeping first non-empty name and batch sequentially', () => {
    const input: ArtistGenreQuery[] = [
      { id: 'a1', name: '' },
      { id: 'a1', name: 'Radiohead' },
      { id: 'a1', name: 'Radiohead Duplicate' },
      { id: 'a2', name: 'Daft Punk' },
      { id: 'a3', name: 'Portishead' },
      { id: 'a2', name: 'Daft Punk Duplicate' },
      { id: 'a4', name: 'Massive Attack' },
      { id: 'a5', name: 'Bjork' },
    ];

    const emissions: ArtistGenreBatchProgress[] = [];
    let completed = false;

    service.fetchArtistGenresBatched(input, 2).subscribe({
      next: (progress) => emissions.push(progress),
      complete: () => {
        completed = true;
      },
    });

    // Only the first batch should be in-flight before it responds
    const pendingBeforeFirst = httpTesting.match('/api/v1/artist-genres');
    expect(pendingBeforeFirst.length).toBe(1);
    const req1 = pendingBeforeFirst[0];
    expect(req1.request.method).toBe('POST');
    expect(req1.request.body).toEqual([
      { id: 'a1', name: 'Radiohead' },
      { id: 'a2', name: 'Daft Punk' },
    ]);
    expect(emissions.length).toBe(0);

    req1.flush({
      a1: ['alternative rock', 'art rock'],
      a2: ['french house', 'electronic'],
    });

    expect(emissions.length).toBe(1);
    expect(emissions[0]).toEqual({
      completedArtists: 2,
      totalArtists: 5,
      percentage: 40,
      genresByArtistId: {
        a1: ['alternative rock', 'art rock'],
        a2: ['french house', 'electronic'],
      },
      failedBatches: 0,
      totalBatches: 3,
      done: false,
    });

    // Second batch is sent only after the first completes
    const pendingBeforeSecond = httpTesting.match('/api/v1/artist-genres');
    expect(pendingBeforeSecond.length).toBe(1);
    const req2 = pendingBeforeSecond[0];
    expect(req2.request.method).toBe('POST');
    expect(req2.request.body).toEqual([
      { id: 'a3', name: 'Portishead' },
      { id: 'a4', name: 'Massive Attack' },
    ]);

    req2.flush({
      a3: ['trip hop'],
      a4: ['trip hop', 'electronic'],
    });

    expect(emissions.length).toBe(2);
    expect(emissions[1]).toEqual({
      completedArtists: 4,
      totalArtists: 5,
      percentage: 80,
      genresByArtistId: {
        a1: ['alternative rock', 'art rock'],
        a2: ['french house', 'electronic'],
        a3: ['trip hop'],
        a4: ['trip hop', 'electronic'],
      },
      failedBatches: 0,
      totalBatches: 3,
      done: false,
    });

    // Third batch is sent only after the second completes
    const pendingBeforeThird = httpTesting.match('/api/v1/artist-genres');
    expect(pendingBeforeThird.length).toBe(1);
    const req3 = pendingBeforeThird[0];
    expect(req3.request.method).toBe('POST');
    expect(req3.request.body).toEqual([{ id: 'a5', name: 'Bjork' }]);

    req3.flush({
      a5: ['art pop', 'electronic'],
    });

    expect(completed).toBeTrue();
    expect(emissions.length).toBe(3);
    expect(emissions[2]).toEqual({
      completedArtists: 5,
      totalArtists: 5,
      percentage: 100,
      genresByArtistId: {
        a1: ['alternative rock', 'art rock'],
        a2: ['french house', 'electronic'],
        a3: ['trip hop'],
        a4: ['trip hop', 'electronic'],
        a5: ['art pop', 'electronic'],
      },
      failedBatches: 0,
      totalBatches: 3,
      done: true,
    });

    // Earlier emitted snapshots remain immutable
    expect(Object.keys(emissions[0].genresByArtistId)).toEqual(['a1', 'a2']);
  });

  it('should never send an Authorization header', () => {
    localStorage.setItem('access_token', 'spotify-secret-token');

    let latest: ArtistGenreBatchProgress | undefined;
    service
      .fetchArtistGenresBatched([{ id: 'a1', name: 'Radiohead' }])
      .subscribe((progress) => {
        latest = progress;
      });

    const req = httpTesting.expectOne('/api/v1/artist-genres');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    expect(req.request.headers.get('Authorization')).toBeNull();

    req.flush({ a1: ['alternative rock'] });
    expect(latest?.done).toBeTrue();
    expect(latest?.genresByArtistId['a1']).toEqual(['alternative rock']);
  });

  it('should continue remaining batches on partial HTTP 500 failure and preserve successful genres', () => {
    const input: ArtistGenreQuery[] = [
      { id: 'a1', name: 'Artist 1' },
      { id: 'a2', name: 'Artist 2' },
      { id: 'a3', name: 'Artist 3' },
      { id: 'a4', name: 'Artist 4' },
      { id: 'a5', name: 'Artist 5' },
    ];

    const emissions: ArtistGenreBatchProgress[] = [];
    let errored = false;
    let completed = false;

    service.fetchArtistGenresBatched(input, 2).subscribe({
      next: (progress) => emissions.push(progress),
      error: () => {
        errored = true;
      },
      complete: () => {
        completed = true;
      },
    });

    const req1 = httpTesting.expectOne('/api/v1/artist-genres');
    req1.flush({ a1: ['shoegaze'], a2: ['dream pop'] });

    const req2 = httpTesting.expectOne('/api/v1/artist-genres');
    req2.flush('Internal Server Error', {
      status: 500,
      statusText: 'Internal Server Error',
    });

    expect(emissions[1].failedBatches).toBe(1);
    expect(emissions[1].done).toBeFalse();
    expect(emissions[1].genresByArtistId['a1']).toEqual(['shoegaze']);
    expect(emissions[1].genresByArtistId['a2']).toEqual(['dream pop']);
    expect(emissions[1].genresByArtistId['a3']).toEqual([]);
    expect(emissions[1].genresByArtistId['a4']).toEqual([]);

    const req3 = httpTesting.expectOne('/api/v1/artist-genres');
    expect(req3.request.body).toEqual([{ id: 'a5', name: 'Artist 5' }]);
    req3.flush({ a5: ['post-punk'] });

    expect(errored).toBeFalse();
    expect(completed).toBeTrue();
    expect(emissions.length).toBe(3);
    expect(emissions[2]).toEqual({
      completedArtists: 5,
      totalArtists: 5,
      percentage: 100,
      genresByArtistId: {
        a1: ['shoegaze'],
        a2: ['dream pop'],
        a3: [],
        a4: [],
        a5: ['post-punk'],
      },
      failedBatches: 1,
      totalBatches: 3,
      done: true,
    });
  });

  it('should finish cleanly with failedBatches === totalBatches and done=true when all batches return 503', () => {
    const input: ArtistGenreQuery[] = [
      { id: 'a1', name: 'Artist 1' },
      { id: 'a2', name: 'Artist 2' },
      { id: 'a3', name: 'Artist 3' },
    ];

    const emissions: ArtistGenreBatchProgress[] = [];
    let errored = false;
    let completed = false;

    service.fetchArtistGenresBatched(input, 2).subscribe({
      next: (progress) => emissions.push(progress),
      error: () => {
        errored = true;
      },
      complete: () => {
        completed = true;
      },
    });

    const req1 = httpTesting.expectOne('/api/v1/artist-genres');
    req1.flush('Service Unavailable', {
      status: 503,
      statusText: 'Service Unavailable',
    });

    const req2 = httpTesting.expectOne('/api/v1/artist-genres');
    req2.flush('Service Unavailable', {
      status: 503,
      statusText: 'Service Unavailable',
    });

    expect(errored).toBeFalse();
    expect(completed).toBeTrue();
    expect(emissions.length).toBe(2);
    expect(emissions[1]).toEqual({
      completedArtists: 3,
      totalArtists: 3,
      percentage: 100,
      genresByArtistId: {
        a1: [],
        a2: [],
        a3: [],
      },
      failedBatches: 2,
      totalBatches: 2,
      done: true,
    });
    expect(emissions[1].failedBatches).toBe(emissions[1].totalBatches);
  });

  it('should default batchSize to 15', () => {
    const input: ArtistGenreQuery[] = Array.from({ length: 16 }, (_, idx) => ({
      id: `artist-${idx + 1}`,
      name: `Artist ${idx + 1}`,
    }));

    const emissions: ArtistGenreBatchProgress[] = [];
    service.fetchArtistGenresBatched(input).subscribe((p) => emissions.push(p));

    const req1 = httpTesting.expectOne('/api/v1/artist-genres');
    expect((req1.request.body as ArtistGenreQuery[]).length).toBe(15);
    req1.flush({});

    const req2 = httpTesting.expectOne('/api/v1/artist-genres');
    expect((req2.request.body as ArtistGenreQuery[]).length).toBe(1);
    req2.flush({ 'artist-16': ['indie'] });

    expect(emissions.length).toBe(2);
    expect(emissions[0].completedArtists).toBe(15);
    expect(emissions[0].totalBatches).toBe(2);
    expect(emissions[0].done).toBeFalse();
    expect(emissions[1].completedArtists).toBe(16);
    expect(emissions[1].percentage).toBe(100);
    expect(emissions[1].done).toBeTrue();
    expect(emissions[1].genresByArtistId['artist-16']).toEqual(['indie']);
  });
});
