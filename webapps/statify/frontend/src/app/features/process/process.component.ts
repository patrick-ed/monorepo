import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  map,
  Observable,
  of,
  Subject,
  switchMap,
  takeUntil,
  tap
} from 'rxjs';
import { Error as ResultError, Idle, Result, Status, Success } from '../../core/models/result.model';
import { ArtistDetails, TrackDetails, UserData, UserProfile } from '../../core/models/spotify.model';
import { ApiService } from '../../core/services/spotify/api.service';
import { TrackProcessing } from './api/track-processing';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { LoadItemsInput, TopItemsTimeRange } from '../../core/services/spotify/inputs';
import { ProcessApi } from './api/process.api';
import { CommonModule } from '@angular/common';
import {
  ArtistGenreBatchProgress,
  ArtistGenreQuery,
  ArtistGenresService
} from '../../core/services/artist-genres.service';

export interface LoadingStep {
  id: string;
  name: string;
  status: Status;
  percentage: number;
}

interface ResolvedArtistGenres {
  id: string;
  name: string;
  genres: string[];
}

/**
 * Page that loads just after a successful Spotify authentication / login
 *
 * This page looks like a loading page for the user and gathers all the statistics from the user including the graph
 * data.
 */
@Component({
  selector: 'app-process',
  imports: [CommonModule],
  templateUrl: './process.component.html',
  styleUrl: './process.component.scss'
})
export class ProcessComponent implements OnInit, OnDestroy {

  private router = inject(Router);
  private spotifyApiService = inject(ApiService);
  private processApi = inject(ProcessApi);
  private trackProcessor = inject(TrackProcessing);
  private artistGenresService = inject(ArtistGenresService);
  private generalUtils = inject(GeneralUtilsService);

  private MAX_SAVED_TRACKS = 1000;
  private destroy$ = new Subject<void>();
  private isDestroyed = false;
  private finalAggregationStarted = false;
  private redirectTimeoutId: ReturnType<typeof setTimeout> | null = null;

  // Data Streams
  private _userProfile$ = new BehaviorSubject<Result<UserProfile>>(new Idle());
  private _userSavedTracks$ = new BehaviorSubject<Result<TrackDetails[]>>(new Idle());
  private _userTopTracks$ = new BehaviorSubject<Result<TrackDetails[]>>(new Idle());
  private _userTopArtists$ = new BehaviorSubject<Result<ArtistDetails[]>>(new Idle());

  private _steps$ = new BehaviorSubject<LoadingStep[]>([
    { id: 'profile', name: 'User Profile', status: Status.IDLE, percentage: 0 },
    { id: 'top_tracks', name: 'Top Tracks', status: Status.IDLE, percentage: 0 },
    { id: 'top_artists', name: 'Top Artists', status: Status.IDLE, percentage: 0 },
    { id: 'saved_tracks', name: 'Library Sync', status: Status.IDLE, percentage: 0 },
    { id: 'graph', name: 'Genre Graph', status: Status.IDLE, percentage: 0 }
  ]);

  // Expose steps and an overall percentage to the UI
  public steps$ = this._steps$.asObservable();
  public overallProgress$ = this._steps$.pipe(
    map(steps => {
      const total = steps.reduce((acc, step) => acc + step.percentage, 0);
      return Math.round(total / steps.length);
    })
  );

  private _loadedUserSavedTracks: TrackDetails[] = this.loadTracksFromCache();
  private _totalUserSavedTracks: number = 0;

  ngOnInit(): void {
    this.redirectIfNotLoggedIn();
    this.setupDataListeners();
    this.triggerDataHarvest();
  }

  ngOnDestroy(): void {
    this.isDestroyed = true;
    if (this.redirectTimeoutId !== null) {
      clearTimeout(this.redirectTimeoutId);
      this.redirectTimeoutId = null;
    }
    this.destroy$.next();
    this.destroy$.complete();
  }

  private setupDataListeners() {
    this.aggregateUserDataListener();
  }

  private triggerDataHarvest() {
    this.fetchUserProfile();
    this.fetchUserTopTracks();
    this.fetchUserTopArtists();
    this.fetchAllUserSavedTracks(this._loadedUserSavedTracks.length);
  }

  private updateProgress(stepId: string, status: Status, percentage: number) {
    const currentSteps = this._steps$.value;
    const updatedSteps = currentSteps.map(step =>
      step.id === stepId ? { ...step, status, percentage } : step
    );
    this._steps$.next(updatedSteps);
  }

  private aggregateUserDataListener() {
    combineLatest([
      this._userProfile$,
      this._userTopTracks$,
      this._userTopArtists$,
      this._userSavedTracks$
    ]).pipe(
      tap(([profile, topTracks, topArtists, savedTracks]) => {
        if (
          !this.finalAggregationStarted &&
          profile.status === Status.SUCCESS &&
          topTracks.status === Status.SUCCESS &&
          topArtists.status === Status.SUCCESS &&
          savedTracks.status === Status.SUCCESS
        ) {
          this.processFinalAggregation(
            profile.data,
            topTracks.data,
            topArtists.data,
            savedTracks.data
          );
        }
      }),
      takeUntil(this.destroy$)
    ).subscribe();
  }

  private processFinalAggregation(
    profile: UserProfile,
    topTracks: TrackDetails[],
    topArtists: ArtistDetails[],
    savedTracks: TrackDetails[]
  ) {
    if (this.finalAggregationStarted) {
      return;
    }
    this.finalAggregationStarted = true;
    this.updateProgress('graph', Status.LOADING, 5);

    const artists = this.trackProcessor.fetchArtistsByTrackDetails(savedTracks);
    let batchCompleted = false;

    this.artistGenresService.fetchArtistGenresBatched(artists).pipe(
      takeUntil(this.destroy$)
    ).subscribe({
      next: (progress) => {
        if (batchCompleted) {
          return;
        }

        const clampedPct = Math.max(0, Math.min(100, progress.percentage ?? 0));
        const scaledPct = Math.round(5 + (clampedPct / 100) * 80);
        this.updateProgress('graph', Status.LOADING, scaledPct);

        if (progress.done) {
          batchCompleted = true;
          this.handleBatchLookupComplete(
            profile,
            topTracks,
            topArtists,
            savedTracks,
            artists,
            progress
          );
        }
      },
      error: (error) => {
        console.error('Failed to fetch artist genres from backend:', error);
        if (!batchCompleted) {
          batchCompleted = true;
          this.updateProgress('graph', Status.ERROR, 0);
        }
      },
      complete: () => {
        if (!batchCompleted && !this.isDestroyed) {
          batchCompleted = true;
          this.updateProgress('graph', Status.ERROR, 0);
        }
      }
    });
  }

  private handleBatchLookupComplete(
    profile: UserProfile,
    topTracks: TrackDetails[],
    topArtists: ArtistDetails[],
    savedTracks: TrackDetails[],
    artists: ArtistGenreQuery[],
    progress: ArtistGenreBatchProgress
  ) {
    const backendGenresById = progress.genresByArtistId ?? {};
    const allBackendBatchesFailed =
      progress.totalBatches > 0 && progress.failedBatches === progress.totalBatches;

    const missedIds = new Set<string>();
    for (const artist of artists) {
      if (this.normalizeGenres(backendGenresById[artist.id]).length === 0) {
        missedIds.add(artist.id);
      }
    }

    if (missedIds.size === 0) {
      if (allBackendBatchesFailed) {
        this.updateProgress('graph', Status.ERROR, 0);
        return;
      }

      this.finalizeGraphData(
        profile,
        topTracks,
        topArtists,
        savedTracks,
        artists,
        backendGenresById,
        {}
      );
      return;
    }

    this.updateProgress('graph', Status.LOADING, 90);
    let fallbackHandled = false;

    this.trackProcessor.fetchArtistDetailsById(this.spotifyApiService, missedIds).pipe(
      catchError((error) => {
        console.error('Failed to fetch fallback artist details from Spotify:', error);
        return of(new ResultError(error));
      }),
      takeUntil(this.destroy$)
    ).subscribe({
      next: (result) => {
        if (fallbackHandled) {
          return;
        }

        if (result.status === Status.LOADING) {
          this.updateProgress('graph', Status.LOADING, 90);
          return;
        }

        if (result.status === Status.ERROR) {
          fallbackHandled = true;
          if (allBackendBatchesFailed) {
            this.updateProgress('graph', Status.ERROR, 0);
            return;
          }
          this.finalizeGraphData(
            profile,
            topTracks,
            topArtists,
            savedTracks,
            artists,
            backendGenresById,
            {}
          );
          return;
        }

        if (result.status === Status.SUCCESS) {
          fallbackHandled = true;
          const fallbackGenresById: Record<string, string[]> = {};
          const fallbackNamesById: Record<string, string> = {};

          for (const artist of result.data ?? []) {
            const id = artist?.id?.trim() ?? '';
            if (!id) {
              continue;
            }
            fallbackGenresById[id] = this.normalizeGenres(artist?.genres);
            const trimmedName = artist?.name?.trim();
            if (trimmedName) {
              fallbackNamesById[id] = trimmedName;
            }
          }

          const hasUsableSpotifyGenres = Object.values(fallbackGenresById).some(
            genres => genres.length > 0
          );

          if (allBackendBatchesFailed && !hasUsableSpotifyGenres) {
            this.updateProgress('graph', Status.ERROR, 0);
            return;
          }

          this.finalizeGraphData(
            profile,
            topTracks,
            topArtists,
            savedTracks,
            artists,
            backendGenresById,
            fallbackGenresById,
            fallbackNamesById
          );
        }
      },
      error: (error) => {
        console.error('Unexpected error during Spotify fallback:', error);
        if (!fallbackHandled) {
          fallbackHandled = true;
          if (allBackendBatchesFailed) {
            this.updateProgress('graph', Status.ERROR, 0);
          } else {
            this.finalizeGraphData(
              profile,
              topTracks,
              topArtists,
              savedTracks,
              artists,
              backendGenresById,
              {}
            );
          }
        }
      },
      complete: () => {
        if (!fallbackHandled && !this.isDestroyed) {
          fallbackHandled = true;
          if (allBackendBatchesFailed) {
            this.updateProgress('graph', Status.ERROR, 0);
          } else {
            this.finalizeGraphData(
              profile,
              topTracks,
              topArtists,
              savedTracks,
              artists,
              backendGenresById,
              {}
            );
          }
        }
      }
    });
  }

  private finalizeGraphData(
    profile: UserProfile,
    topTracks: TrackDetails[],
    topArtists: ArtistDetails[],
    savedTracks: TrackDetails[],
    artists: ArtistGenreQuery[],
    backendGenresById: Record<string, string[]>,
    fallbackGenresById: Record<string, string[]>,
    fallbackNamesById: Record<string, string> = {}
  ) {
    try {
      const resolvedById = new Map<string, ResolvedArtistGenres>();

      for (const artist of artists) {
        const backendGenres = this.normalizeGenres(backendGenresById[artist.id]);
        const fallbackGenres = this.normalizeGenres(fallbackGenresById[artist.id]);
        const genres = backendGenres.length > 0 ? backendGenres : fallbackGenres;

        resolvedById.set(artist.id, {
          id: artist.id,
          name: artist.name || fallbackNamesById[artist.id] || '',
          genres
        });
      }

      for (const topArtist of topArtists ?? []) {
        const id = topArtist?.id?.trim() ?? '';
        if (!id) {
          continue;
        }
        const topArtistGenres = this.normalizeGenres(topArtist?.genres);
        const topArtistName = topArtist?.name?.trim() ?? '';
        const existing = resolvedById.get(id);

        if (existing) {
          const mergedGenres =
            topArtistGenres.length > 0
              ? Array.from(new Set([...existing.genres, ...topArtistGenres]))
              : existing.genres;
          resolvedById.set(id, {
            id,
            name: existing.name || topArtistName,
            genres: mergedGenres
          });
        } else {
          resolvedById.set(id, {
            id,
            name: topArtistName,
            genres: topArtistGenres
          });
        }
      }

      const resolvedArtists = Array.from(resolvedById.values());
      const genreGroups = this.trackProcessor.condenseGenres(resolvedArtists);
      const graphData = this.trackProcessor.prepareGenreData(genreGroups);

      const enrichedTopArtists: ArtistDetails[] = (topArtists ?? []).map(artist => {
        const id = artist?.id?.trim() ?? '';
        const resolved = id ? resolvedById.get(id) : undefined;
        const existingGenres = this.normalizeGenres(artist?.genres);
        const genres = resolved && resolved.genres.length > 0 ? resolved.genres : existingGenres;
        return {
          ...artist,
          genres
        };
      });

      const userData: UserData = {
        userProfile: profile,
        topTracks: topTracks,
        topArtists: enrichedTopArtists,
        genreGraphData: graphData
      };

      const artistGenres = resolvedArtists.filter(artist => artist.genres.length > 0);

      this.generalUtils.saveItemsToLocalStorage('userData', [userData]);
      this.generalUtils.saveItemsToLocalStorage('savedTracks', savedTracks);
      this.generalUtils.saveItemsToLocalStorage('genreGraphData', [graphData]);
      this.generalUtils.saveItemsToLocalStorage('artistGenres', artistGenres);

      this.updateProgress('graph', Status.SUCCESS, 100);

      // brief delay so the user sees 100% before redirecting
      this.redirectTimeoutId = setTimeout(() => {
        this.redirectTimeoutId = null;
        this.router.navigate(['/dashboard']);
      }, 800);
    } catch (error) {
      console.error('Failed to finalize genre graph data:', error);
      this.updateProgress('graph', Status.ERROR, 0);
    }
  }

  private normalizeGenres(genres: unknown): string[] {
    if (!Array.isArray(genres)) {
      return [];
    }
    return genres.filter(
      (genre): genre is string => typeof genre === 'string' && genre.trim().length > 0
    );
  }

  private fetchUserProfile() {
    this.updateProgress('profile', Status.LOADING, 50);
    this.processApi.fetchUserProfile(this.spotifyApiService).pipe(
      catchError((error) => of(new ResultError(error))),
      takeUntil(this.destroy$)
    ).subscribe(result => {
      this._userProfile$.next(result);
      if (result.status === Status.SUCCESS) {
        this.updateProgress('profile', Status.SUCCESS, 100);
      } else if (result.status === Status.ERROR) {
        this.updateProgress('profile', Status.ERROR, 0);
      }
    });
  }

  private fetchUserTopTracks() {
    this.updateProgress('top_tracks', Status.LOADING, 50);
    const loadTopItemsInput = {
      timeRange: TopItemsTimeRange.LONG_TERM,
      limit: 50,
      offset: 0
    };

    this.processApi.fetchUserTopTracks(this.spotifyApiService, loadTopItemsInput).pipe(
      catchError((error) => of(new ResultError(error))),
      takeUntil(this.destroy$)
    ).subscribe(result => {
      if (result.status === Status.SUCCESS) {
        this._userTopTracks$.next(new Success(result.data.items));
        this.updateProgress('top_tracks', Status.SUCCESS, 100);
      } else if (result.status === Status.ERROR) {
        this._userTopTracks$.next(result);
        this.updateProgress('top_tracks', Status.ERROR, 0);
      } else {
        this._userTopTracks$.next(result);
      }
    });
  }

  private fetchUserTopArtists() {
    this.updateProgress('top_artists', Status.LOADING, 30);
    const loadTopItemsInput = {
      timeRange: TopItemsTimeRange.LONG_TERM,
      limit: 50,
      offset: 0
    };

    this.processApi.fetchUserTopArtists(this.spotifyApiService, loadTopItemsInput).pipe(
      catchError((error) => of(new ResultError(error))),
      switchMap((result): Observable<Result<ArtistDetails[]>> => {
        if (result.status === Status.SUCCESS) {
          const artistIds = new Set(
            result.data.items.map(a => a.id).filter((id): id is string => Boolean(id))
          );
          if (artistIds.size === 0) {
            return of(new Success<ArtistDetails[]>([]));
          }
          return this.trackProcessor.fetchArtistDetailsById(this.spotifyApiService, artistIds).pipe(
            catchError((error) => of(new ResultError(error)))
          );
        }
        return of(result);
      }),
      takeUntil(this.destroy$)
    ).subscribe(detailsResult => {
      this._userTopArtists$.next(detailsResult);
      if (detailsResult.status === Status.SUCCESS) {
        this.updateProgress('top_artists', Status.SUCCESS, 100);
      } else if (detailsResult.status === Status.ERROR) {
        this.updateProgress('top_artists', Status.ERROR, 0);
      }
    });
  }

  private fetchAllUserSavedTracks(fetchedTracks: number) {
    const loadItemsInput: LoadItemsInput = { offset: fetchedTracks, limit: 50 };

    if (this._totalUserSavedTracks > 0 && (fetchedTracks >= this._totalUserSavedTracks || fetchedTracks >= this.MAX_SAVED_TRACKS)) {
      this._userSavedTracks$.next(new Success(this._loadedUserSavedTracks));
      this.updateProgress('saved_tracks', Status.SUCCESS, 100);
      return;
    }

    this.processApi.fetchUserSavedTracks(this.spotifyApiService, loadItemsInput).pipe(
      catchError((error) => of(new ResultError(error))),
      takeUntil(this.destroy$)
    ).subscribe(result => {
      if (result.status === Status.SUCCESS) {
        this._totalUserSavedTracks = result.data.total;
        this._loadedUserSavedTracks = [...this._loadedUserSavedTracks, ...result.data.items];

        // Calculate dynamic percentage based on total tracks to be fetched
        const limit = Math.min(this._totalUserSavedTracks, this.MAX_SAVED_TRACKS);
        const currentPercentage = limit > 0
          ? Math.min(Math.round((this._loadedUserSavedTracks.length / limit) * 100), 99)
          : 99;
        this.updateProgress('saved_tracks', Status.LOADING, currentPercentage);

        const nextOffset = result.data.offset + result.data.limit;
        if (nextOffset < this._totalUserSavedTracks && nextOffset < this.MAX_SAVED_TRACKS) {
          this.fetchAllUserSavedTracks(nextOffset);
        } else {
          this._userSavedTracks$.next(new Success(this._loadedUserSavedTracks));
          this.updateProgress('saved_tracks', Status.SUCCESS, 100);
        }
      } else if (result.status === Status.ERROR) {
        this._userSavedTracks$.next(result);
        this.updateProgress('saved_tracks', Status.ERROR, 0);
      }
    });
  }

  private redirectIfNotLoggedIn() {
    if (!localStorage.getItem('access_token')) this.router.navigate(['/']);
  }

  private loadTracksFromCache(): TrackDetails[] {
    const result = this.generalUtils.loadItemsFromLocalStorage<TrackDetails>("savedTracks");
    return result.status === Status.SUCCESS ? result.data : [];
  }
}
