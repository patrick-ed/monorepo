import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, concatMap, from, map, of, scan } from 'rxjs';

export interface ArtistGenreQuery {
  id: string;
  name: string;
}

export interface ArtistGenreBatchProgress {
  completedArtists: number;
  totalArtists: number;
  percentage: number; // 0..100
  genresByArtistId: Record<string, string[]>;
  failedBatches: number;
  totalBatches: number;
  done: boolean;
}

interface BatchResult {
  batchIndex: number;
  batchCount: number;
  genres: Record<string, string[]>;
  failed: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class ArtistGenresService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = '/api/v1/artist-genres';

  public fetchArtistGenresBatched(
    artists: ArtistGenreQuery[],
    batchSize = 15
  ): Observable<ArtistGenreBatchProgress> {
    const uniqueArtists = this.deduplicateArtists(artists);

    if (uniqueArtists.length === 0) {
      return of({
        completedArtists: 0,
        totalArtists: 0,
        percentage: 100,
        genresByArtistId: {},
        failedBatches: 0,
        totalBatches: 0,
        done: true,
      });
    }

    const effectiveBatchSize = Math.max(1, Math.floor(batchSize));
    const chunks = this.chunkArtists(uniqueArtists, effectiveBatchSize);
    const totalArtists = uniqueArtists.length;
    const totalBatches = chunks.length;

    const initialProgress: ArtistGenreBatchProgress = {
      completedArtists: 0,
      totalArtists,
      percentage: 0,
      genresByArtistId: {},
      failedBatches: 0,
      totalBatches,
      done: false,
    };

    return from(chunks).pipe(
      concatMap((chunk, batchIndex) =>
        this.http.post<Record<string, string[]>>(this.endpoint, chunk).pipe(
          map((response): BatchResult => ({
            batchIndex,
            batchCount: chunk.length,
            genres: this.normalizeBatchResponse(chunk, response),
            failed: false,
          })),
          catchError((): Observable<BatchResult> =>
            of({
              batchIndex,
              batchCount: chunk.length,
              genres: this.emptyBatchGenres(chunk),
              failed: true,
            })
          )
        )
      ),
      scan((acc, batchResult): ArtistGenreBatchProgress => {
        const completedArtists = acc.completedArtists + batchResult.batchCount;
        const failedBatches = acc.failedBatches + (batchResult.failed ? 1 : 0);
        const done = batchResult.batchIndex === totalBatches - 1;

        return {
          completedArtists,
          totalArtists,
          percentage: Math.round((completedArtists / totalArtists) * 100),
          genresByArtistId: {
            ...acc.genresByArtistId,
            ...batchResult.genres,
          },
          failedBatches,
          totalBatches,
          done,
        };
      }, initialProgress)
    );
  }

  private deduplicateArtists(artists: ArtistGenreQuery[]): ArtistGenreQuery[] {
    const byId = new Map<string, ArtistGenreQuery>();

    for (const artist of artists) {
      const id = artist?.id?.trim() ?? '';
      if (!id) {
        continue;
      }

      const name = artist?.name?.trim() ?? '';
      const existing = byId.get(id);
      if (!existing) {
        byId.set(id, { id, name });
      } else if (!existing.name && name) {
        existing.name = name;
      }
    }

    return Array.from(byId.values()).filter((artist) => artist.name.length > 0);
  }

  private chunkArtists(artists: ArtistGenreQuery[], batchSize: number): ArtistGenreQuery[][] {
    const chunks: ArtistGenreQuery[][] = [];
    for (let i = 0; i < artists.length; i += batchSize) {
      chunks.push(artists.slice(i, i + batchSize));
    }
    return chunks;
  }

  private normalizeBatchResponse(
    chunk: ArtistGenreQuery[],
    response: Record<string, string[]> | null | undefined
  ): Record<string, string[]> {
    const genres: Record<string, string[]> = {};
    for (const artist of chunk) {
      const rawGenres = response?.[artist.id];
      genres[artist.id] = Array.isArray(rawGenres) ? [...rawGenres] : [];
    }
    if (response) {
      for (const [artistId, rawGenres] of Object.entries(response)) {
        if (!(artistId in genres) && Array.isArray(rawGenres)) {
          genres[artistId] = [...rawGenres];
        }
      }
    }
    return genres;
  }

  private emptyBatchGenres(chunk: ArtistGenreQuery[]): Record<string, string[]> {
    const genres: Record<string, string[]> = {};
    for (const artist of chunk) {
      genres[artist.id] = [];
    }
    return genres;
  }
}
