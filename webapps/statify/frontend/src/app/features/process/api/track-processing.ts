import { catchError, forkJoin, map, Observable, of, startWith } from "rxjs";
import { Error, Loading, Result, Success } from "../../../core/models/result.model";
import { ArtistDetails, MultipleArtistDetails, TrackDetails } from "../../../core/models/spotify.model";
import { ApiService } from "../../../core/services/spotify/api.service";
import { Injectable } from "@angular/core";
import { GenreGraphData, GenreLink, GenreNode } from "../../../core/d3/interfaces";
import { ArtistGenreQuery } from "../../../core/services/artist-genres.service";

@Injectable({
    providedIn: 'root'
})
export class TrackProcessing {

    private readonly ARTIST_CHUNK_LIMIT = 50;

    public fetchArtistIdsByTrackDetails(tracks: TrackDetails[]): Set<string> {
        const artistIds = new Set<string>
        tracks.forEach(track =>
            track.track.artists.forEach(artist =>
                artistIds.add(artist.id)
            )
        )
        return artistIds
    }

    public fetchArtistsByTrackDetails(tracks: TrackDetails[]): ArtistGenreQuery[] {
        const artistsById = new Map<string, ArtistGenreQuery>();

        for (const trackItem of tracks ?? []) {
            const artists = trackItem?.track?.artists;
            if (!Array.isArray(artists)) {
                continue;
            }

            for (const artist of artists) {
                const id = artist?.id?.trim() ?? '';
                const name = artist?.name?.trim() ?? '';
                if (!id || !name || artistsById.has(id)) {
                    continue;
                }

                artistsById.set(id, { id, name });
            }
        }

        return Array.from(artistsById.values());
    }

    public fetchArtistDetailsById(
        spotifyApiService: ApiService,
        artistIds: Set<string>
    ): Observable<Result<ArtistDetails[]>> {

        if (artistIds.size === 0) { return of(new Success([]));}

        const idsArray = [...artistIds];
        const chunks: string[][] = [];
        for (let i = 0; i < idsArray.length; i += this.ARTIST_CHUNK_LIMIT) {
            chunks.push(idsArray.slice(i, i + this.ARTIST_CHUNK_LIMIT));
        }

        const chunkObservables: Observable<MultipleArtistDetails>[] = chunks.map(chunk => {
            const idsString = chunk.join(',');
            return spotifyApiService.getArtistDetails(idsString);
        });

        if (chunkObservables.length === 0) {
            return of(new Success([]));
        }

        return forkJoin(chunkObservables).pipe(
            map(results => {
                const allArtists: ArtistDetails[] = results.flatMap(result => result.artists);
                return new Success(allArtists);
            }),
            startWith(new Loading()),
            catchError(error => {
                console.error("Failed to fetch artist details:", error);
                return of(new Error("An error occurred while fetching artist details."));
            })
        );
    }

    public condenseGenres(
        artistDetails: ReadonlyArray<{ id?: string; name?: string; genres?: string[] | null }>
    ): string[][] {
        const genres: string[][] = [];
        for (const artist of artistDetails ?? []) {
            if (Array.isArray(artist?.genres) && artist.genres.length > 1) {
                genres.push([...artist.genres]);
            }
        }
        return genres;
    }

    public prepareGenreData(genreGroups: string[][]): GenreGraphData {
        const genreNodes: GenreNode[] = this.createNodes(genreGroups);
        const genreLinks: GenreLink[] = this.linkGenres(genreGroups);

        return {
            nodes: genreNodes,
            links: genreLinks
        };
    }

    public linkGenres(genreGroups: string[][]): GenreLink[] {
        const linkMap = new Map<string, GenreLink>();

        for (const genreGroup of genreGroups ?? []) {
            const groupLinks = this.connectNodes([], genreGroup);
            for (const link of groupLinks) {
                const [source, target] = this.canonicalizePair(link.source, link.target);
                const key = `${source}\0${target}`;
                const existing = linkMap.get(key);
                if (existing) {
                    existing.lineWeight += link.lineWeight;
                } else {
                    linkMap.set(key, {
                        source,
                        target,
                        lineWeight: link.lineWeight
                    });
                }
            }
        }

        return Array.from(linkMap.values());
    }

    public createNodes(genreGroups: string[][]): GenreNode[] {
        const genreSet = new Set<string>();
        for (const group of genreGroups ?? []) {
            if (Array.isArray(group)) {
                for (const genre of group) {
                    genreSet.add(genre);
                }
            }
        }

        return Array.from(genreSet, genreId => ({
            id: genreId
        }));
    }

    public connectNodes(genreLinks: GenreLink[] = [], genreGroup: string[] = []): GenreLink[] {
        const result: GenreLink[] = Array.isArray(genreLinks) ? [...genreLinks] : [];
        if (!Array.isArray(genreGroup) || genreGroup.length < 2) {
            return result;
        }

        const uniqueGenres = Array.from(new Set(genreGroup));
        if (uniqueGenres.length < 2) {
            return result;
        }

        for (let i = 0; i < uniqueGenres.length - 1; i++) {
            for (let j = i + 1; j < uniqueGenres.length; j++) {
                const [source, target] = this.canonicalizePair(uniqueGenres[i], uniqueGenres[j]);
                result.push({
                    source,
                    target,
                    lineWeight: 1
                });
            }
        }

        return result;
    }

    private canonicalizePair(a: string, b: string): [string, string] {
        return a < b ? [a, b] : [b, a];
    }
}
