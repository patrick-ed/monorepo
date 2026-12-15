import { CommonModule } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';

import { GenreGraphData } from '../../core/d3/interfaces';
import { Status } from '../../core/models/result.model';
import { Artist, TrackDetails, UserData, UserProfile } from '../../core/models/spotify.model';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import {
  CONSTELLATION_PALETTE,
  ConstellationPreviewComponent,
} from '../../shared/components/constellation-preview/constellation-preview.component';

export type DashboardTab = 'artists' | 'tracks' | 'genres';

export interface TopArtistItem {
  id: string;
  name: string;
  primaryGenre: string | null;
}

export interface TopTrackItem {
  id: string;
  name: string;
  artistName: string;
  duration: string;
}

export interface TopGenreItem {
  id: string;
  degree: number;
  percentage: number;
  color: string;
}

function resolveEndpointId(endpoint: string | { id: string } | undefined | null): string {
  if (!endpoint) {
    return '';
  }
  return typeof endpoint === 'string' ? endpoint : endpoint.id ?? '';
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, ConstellationPreviewComponent],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss',
})
export class DashboardComponent implements OnInit {
  private router = inject(Router);
  private generalUtils = inject(GeneralUtilsService);

  public activeTab: DashboardTab = 'artists';

  public displayName = 'Spotify Listener';
  public avatarUrl: string | null = null;
  public avatarInitial = 'S';
  public savedTracksCount = 0;
  public genreCount = 0;
  public followersCount = 0;

  public genreGraphData: GenreGraphData | null = null;
  public clusterCount = 0;
  public topGenreName: string | null = null;

  public topArtists: TopArtistItem[] = [];
  public topTracks: TopTrackItem[] = [];
  public topGenres: TopGenreItem[] = [];

  ngOnInit(): void {
    this.loadDashboardData();
  }

  public setActiveTab(tab: DashboardTab): void {
    this.activeTab = tab;
  }

  public formatRank(index: number): string {
    return (index + 1).toString().padStart(2, '0');
  }

  public formatDuration(durationMs: number | undefined | null): string {
    if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) {
      return '—';
    }
    const totalSeconds = Math.floor(durationMs / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  public onClickResync(): void {
    this.router.navigate(['/process']);
  }

  public onClickViewGenreGraph(): void {
    this.router.navigate(['/genreGraph']);
  }

  public onSelectGenre(genre: string): void {
    if (!genre) {
      return;
    }
    this.router.navigate(['/genreGraph'], { queryParams: { genre } });
  }

  private loadDashboardData(): void {
    const userDataResult = this.generalUtils.loadItemsFromLocalStorage<UserData>('userData');
    const savedTracksResult = this.generalUtils.loadItemsFromLocalStorage<TrackDetails>('savedTracks');

    if (savedTracksResult.status === Status.SUCCESS && Array.isArray(savedTracksResult.data)) {
      this.savedTracksCount = savedTracksResult.data.length;
    }

    let graphData: GenreGraphData | null = null;

    if (userDataResult.status === Status.SUCCESS && userDataResult.data.length > 0) {
      const data = userDataResult.data[0];
      this.applyUserProfile(data.userProfile);
      this.topArtists = this.mapTopArtists(data.topArtists);
      this.topTracks = this.mapTopTracks(data.topTracks);
      if (data.genreGraphData?.nodes?.length) {
        graphData = data.genreGraphData;
      }
    }

    if (!graphData) {
      const cachedGraphResult = this.generalUtils.loadItemsFromLocalStorage<GenreGraphData>('genreGraphData');
      if (cachedGraphResult.status === Status.SUCCESS && cachedGraphResult.data.length > 0) {
        const cached = cachedGraphResult.data[0];
        if (cached?.nodes?.length) {
          graphData = cached;
        }
      }
    }

    this.genreGraphData = graphData;
    this.genreCount = graphData?.nodes?.length ?? 0;
    this.computeGenreMetrics(graphData);
  }

  private applyUserProfile(profile: UserProfile | undefined): void {
    if (!profile) {
      return;
    }
    const name = profile.display_name?.trim();
    if (name) {
      this.displayName = name;
      this.avatarInitial = name.charAt(0).toUpperCase();
    }
    this.avatarUrl = profile.images?.[0]?.url ?? null;
    this.followersCount = profile.followers?.total ?? 0;
  }

  private mapTopArtists(artists: Artist[] | undefined): TopArtistItem[] {
    if (!Array.isArray(artists)) {
      return [];
    }
    return artists.slice(0, 20).map((artist, index) => {
      const genres = (artist as unknown as { genres?: unknown }).genres;
      const primaryGenre =
        Array.isArray(genres) && typeof genres[0] === 'string' && genres[0].trim().length > 0
          ? genres[0].trim()
          : null;
      return {
        id: artist?.id ?? `artist-${index}`,
        name: artist?.name ?? 'Unknown artist',
        primaryGenre,
      };
    });
  }

  private mapTopTracks(tracks: TrackDetails[] | undefined): TopTrackItem[] {
    if (!Array.isArray(tracks)) {
      return [];
    }
    return tracks.slice(0, 20).map((item, index) => {
      const raw = (item as unknown as { track?: any })?.track ?? (item as unknown as any);
      const artists = Array.isArray(raw?.artists)
        ? raw.artists
            .map((a: { name?: string }) => a?.name)
            .filter((name: string | undefined): name is string => Boolean(name))
            .join(', ')
        : '';
      return {
        id: raw?.id ?? `track-${index}`,
        name: raw?.name ?? 'Unknown track',
        artistName: artists || 'Unknown artist',
        duration: this.formatDuration(raw?.duration_ms),
      };
    });
  }

  private computeGenreMetrics(graphData: GenreGraphData | null): void {
    if (!graphData || !Array.isArray(graphData.nodes) || graphData.nodes.length === 0) {
      this.topGenres = [];
      this.clusterCount = 0;
      this.topGenreName = null;
      return;
    }

    const degreeMap = new Map<string, number>();
    const adjacency = new Map<string, string[]>();

    for (const node of graphData.nodes) {
      if (!node?.id) {
        continue;
      }
      degreeMap.set(node.id, 0);
      adjacency.set(node.id, []);
    }

    const links = Array.isArray(graphData.links) ? graphData.links : [];
    for (const link of links) {
      const s = resolveEndpointId(link.source as string | { id: string });
      const t = resolveEndpointId(link.target as string | { id: string });
      if (s && t && s !== t && degreeMap.has(s) && degreeMap.has(t)) {
        degreeMap.set(s, (degreeMap.get(s) ?? 0) + 1);
        degreeMap.set(t, (degreeMap.get(t) ?? 0) + 1);
        adjacency.get(s)!.push(t);
        adjacency.get(t)!.push(s);
      }
    }

    const sortedIds = [...degreeMap.keys()].sort((a, b) => {
      const diff = (degreeMap.get(b) ?? 0) - (degreeMap.get(a) ?? 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    const clusterByNode = this.assignClusterColors(sortedIds, adjacency);
    const distinctClusters = new Set(clusterByNode.values());
    this.clusterCount = distinctClusters.size;
    this.topGenreName = sortedIds[0] ?? null;

    const maxDegree = Math.max(1, ...sortedIds.map((id) => degreeMap.get(id) ?? 0));
    this.topGenres = sortedIds.slice(0, 20).map((id) => {
      const degree = degreeMap.get(id) ?? 0;
      const clusterIdx = clusterByNode.get(id) ?? 0;
      return {
        id,
        degree,
        percentage: degree > 0 ? Math.max(8, Math.round((degree / maxDegree) * 100)) : 4,
        color: CONSTELLATION_PALETTE[clusterIdx % CONSTELLATION_PALETTE.length],
      };
    });
  }

  private assignClusterColors(
    sortedIds: string[],
    adjacency: Map<string, string[]>
  ): Map<string, number> {
    const paletteLen = CONSTELLATION_PALETTE.length;
    const clusters = new Map<string, number>();
    const componentSizes: number[] = [];
    let nextCluster = 0;

    for (const id of sortedIds) {
      if (clusters.has(id)) {
        continue;
      }
      const queue: string[] = [id];
      clusters.set(id, nextCluster);
      let size = 0;
      while (queue.length > 0) {
        const current = queue.shift()!;
        size++;
        for (const neighbor of adjacency.get(current) ?? []) {
          if (!clusters.has(neighbor)) {
            clusters.set(neighbor, nextCluster);
            queue.push(neighbor);
          }
        }
      }
      componentSizes.push(size);
      nextCluster++;
    }

    const largestComponent = componentSizes.length > 0 ? Math.max(...componentSizes) : 0;
    if (sortedIds.length >= paletteLen && largestComponent > sortedIds.length * 0.65) {
      const partitioned = new Map<string, number>();
      const queue: string[] = [];
      const seedCount = Math.min(paletteLen, sortedIds.length);

      for (let i = 0; i < seedCount; i++) {
        partitioned.set(sortedIds[i], i);
        queue.push(sortedIds[i]);
      }

      while (queue.length > 0) {
        const current = queue.shift()!;
        const currentCluster = partitioned.get(current)!;
        for (const neighbor of adjacency.get(current) ?? []) {
          if (!partitioned.has(neighbor)) {
            partitioned.set(neighbor, currentCluster);
            queue.push(neighbor);
          }
        }
      }

      sortedIds.forEach((id, idx) => {
        if (!partitioned.has(id)) {
          partitioned.set(id, idx % paletteLen);
        }
      });
      return partitioned;
    }

    return clusters;
  }
}
