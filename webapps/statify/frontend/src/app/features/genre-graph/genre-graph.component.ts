import ForceGraph3D, { ForceGraph3DInstance } from '3d-force-graph';
import {
  AfterViewInit,
  Component,
  ElementRef,
  InjectionToken,
  NgZone,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Subscription } from 'rxjs';
import type { LinkObject, NodeObject } from 'three-forcegraph';
import SpriteText from 'three-spritetext';
import { GenreGraphData, GenreLink, GenreNode } from '../../core/d3/interfaces';
import { Status } from '../../core/models/result.model';
import { Artist, TrackDetails, UserData } from '../../core/models/spotify.model';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { CONSTELLATION_PALETTE } from '../../shared/components/constellation-preview/constellation-preview.component';

export interface ArtistGenreEntry {
  id: string;
  name: string;
  genres: string[];
}

export interface GenreTrackSummary {
  id: string;
  title: string;
  artists: string;
  duration: string;
}

interface NormalizedTrack {
  id: string;
  title: string;
  artistIds: string[];
  artistNames: string[];
  duration: string;
}

export interface EnrichedGenreNode extends NodeObject {
  id: string;
  degree: number;
  occurrenceCount: number;
  cluster: number;
  color: string;
  val: number;
  isHub: boolean;
}

export interface EnrichedGenreLink extends LinkObject<EnrichedGenreNode> {
  source: string | EnrichedGenreNode;
  target: string | EnrichedGenreNode;
  lineWeight: number;
}

export type ForceGraphFactory = (
  elem: HTMLElement
) => ForceGraph3DInstance<EnrichedGenreNode, EnrichedGenreLink>;

export const FORCE_GRAPH_FACTORY = new InjectionToken<ForceGraphFactory>(
  'FORCE_GRAPH_FACTORY',
  {
    providedIn: 'root',
    factory: () => (elem: HTMLElement) =>
      new ForceGraph3D(elem) as unknown as ForceGraph3DInstance<
        EnrichedGenreNode,
        EnrichedGenreLink
      >,
  }
);

const GRAPH_BG_HEX = '#040406';
const DIM_LINK_COLOR = '#12131a';
const MAX_SEARCH_RESULTS = 8;
const MAX_INSPECTOR_NEIGHBORS = 12;
const MAX_NEIGHBOR_LABELS = 24;
export const NODE_REL_SIZE = 2.6;
export const MIN_NODE_VAL = 1;
export const MAX_NODE_VAL = 14;
const MIN_OCCURRENCE_LOG_SPAN = 1;

function isPositiveFiniteCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function normalizeGenreKey(genre: string): string {
  return genre.trim().toLowerCase();
}

export function computeOccurrenceNodeVal(
  occurrenceCount: number,
  minCount: number,
  maxCount: number
): number {
  const safeCount =
    Number.isFinite(occurrenceCount) && occurrenceCount > 0
      ? occurrenceCount
      : 0;
  const safeMin = Number.isFinite(minCount) && minCount > 0 ? minCount : 0;
  const safeMax = Math.max(
    safeMin,
    Number.isFinite(maxCount) && maxCount > 0 ? maxCount : 0
  );

  if (safeMax <= safeMin) {
    return MIN_NODE_VAL;
  }

  const minLog = Math.log1p(safeMin);
  const maxLog = Math.log1p(safeMax);
  const logSpan = Math.max(maxLog - minLog, MIN_OCCURRENCE_LOG_SPAN);
  const ratio = Math.min(
    1,
    Math.max(0, (Math.log1p(safeCount) - minLog) / logSpan)
  );
  return MIN_NODE_VAL + ratio * (MAX_NODE_VAL - MIN_NODE_VAL);
}

function resolveEndpointId(
  endpoint: string | number | NodeObject | undefined
): string {
  if (typeof endpoint === 'string') {
    return endpoint;
  }
  if (typeof endpoint === 'number') {
    return String(endpoint);
  }
  if (endpoint && typeof endpoint === 'object' && endpoint.id !== undefined) {
    return String(endpoint.id);
  }
  return '';
}

function dimHexColor(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) {
    return '#1a1d24';
  }
  const bgR = 4;
  const bgG = 4;
  const bgB = 6;
  const r = Math.round(bgR + (parseInt(clean.slice(0, 2), 16) - bgR) * factor);
  const g = Math.round(bgG + (parseInt(clean.slice(2, 4), 16) - bgG) * factor);
  const b = Math.round(bgB + (parseInt(clean.slice(4, 6), 16) - bgB) * factor);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

@Component({
  selector: 'app-genre-graph',
  standalone: true,
  imports: [],
  templateUrl: './genre-graph.component.html',
  styleUrl: './genre-graph.component.scss',
})
export class GenreGraphComponent implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('graphContainer', { static: false })
  private graphContainerRef?: ElementRef<HTMLElement>;

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly generalUtils = inject(GeneralUtilsService);
  private readonly ngZone = inject(NgZone);
  private readonly createForceGraph = inject(FORCE_GRAPH_FACTORY);

  private graph: ForceGraph3DInstance<
    EnrichedGenreNode,
    EnrichedGenreLink
  > | null = null;
  private queryParamsSub: Subscription | null = null;
  private deepLinkTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeListenerBound = false;

  private readonly spriteCache = new Map<string, SpriteText>();
  private readonly spriteEmphasis = new Map<string, 'primary' | 'secondary'>();

  nodes: EnrichedGenreNode[] = [];
  links: EnrichedGenreLink[] = [];
  nodeMap = new Map<string, EnrichedGenreNode>();
  adjacencyMap = new Map<string, Set<string>>();
  hubNodeIds = new Set<string>();

  hasGraphData = false;
  nodeCount = 0;
  linkCount = 0;

  selectedNode: EnrichedGenreNode | null = null;
  hoveredNode: EnrichedGenreNode | null = null;
  selectedNeighbors: EnrichedGenreNode[] = [];
  matchingArtists: string[] = [];
  matchingTracks: GenreTrackSummary[] = [];

  searchQuery = '';
  searchResults: EnrichedGenreNode[] = [];
  searchFocused = false;

  private artistGenres: ArtistGenreEntry[] = [];
  private libraryTracks: NormalizedTrack[] = [];
  private pendingDeepLinkGenre: string | null = null;
  private hasFlownToDeepLink = false;

  private readonly handleWindowResize = (): void => {
    if (!this.graph) {
      return;
    }
    const container = this.graphContainerRef?.nativeElement;
    const width = container?.clientWidth || window.innerWidth;
    const height = container?.clientHeight || window.innerHeight;
    this.graph.width(width).height(height);
  };

  ngOnInit(): void {
    this.artistGenres = this.loadArtistGenres();
    this.libraryTracks = this.loadLibraryTracks();
    const rawData = this.loadGenreGraphData();
    if (rawData && Array.isArray(rawData.nodes) && rawData.nodes.length > 0) {
      this.processGraphData(rawData);
      this.hasGraphData = true;
    } else {
      this.hasGraphData = false;
    }

    this.queryParamsSub = this.route.queryParams.subscribe((params) => {
      const genreParam = params['genre'];
      if (typeof genreParam === 'string' && genreParam.trim().length > 0) {
        this.pendingDeepLinkGenre = genreParam.trim();
        this.hasFlownToDeepLink = false;
        if (this.hasGraphData) {
          this.tryApplyDeepLink(Boolean(this.graph));
        }
      }
    });
  }

  ngAfterViewInit(): void {
    const container = this.graphContainerRef?.nativeElement;
    if (this.hasGraphData && container) {
      this.initializeGraph(container);
    }
  }

  ngOnDestroy(): void {
    this.queryParamsSub?.unsubscribe();
    this.queryParamsSub = null;

    if (this.deepLinkTimer !== null) {
      clearTimeout(this.deepLinkTimer);
      this.deepLinkTimer = null;
    }

    if (this.resizeListenerBound && typeof window !== 'undefined') {
      window.removeEventListener('resize', this.handleWindowResize);
      this.resizeListenerBound = false;
    }

    for (const sprite of this.spriteCache.values()) {
      const material = (
        sprite as unknown as {
          material?: { map?: { dispose?: () => void }; dispose?: () => void };
        }
      ).material;
      material?.map?.dispose?.();
      material?.dispose?.();
    }
    this.spriteCache.clear();
    this.spriteEmphasis.clear();

    if (this.graph) {
      this.graph.pauseAnimation?.();
      const renderer = this.graph.renderer?.();
      renderer?.dispose?.();
      renderer?.forceContextLoss?.();
      (this.graph as { _destructor?: () => void })._destructor?.();
      this.graph = null;
    }

    if (this.graphContainerRef?.nativeElement) {
      this.graphContainerRef.nativeElement.innerHTML = '';
    }
  }

  goBack(): void {
    this.router.navigate(['/dashboard']);
  }

  onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    this.searchQuery = input?.value ?? '';
    this.updateSearchResults();
  }

  onSearchFocus(): void {
    this.searchFocused = true;
    this.updateSearchResults();
  }

  onSearchBlur(): void {
    // Allow click events on dropdown items to fire before closing.
    setTimeout(() => {
      this.searchFocused = false;
    }, 150);
  }

  onSearchEnter(): void {
    const query = this.searchQuery.trim().toLowerCase();
    if (!query) {
      return;
    }
    const exactMatch = this.nodes.find((n) => n.id.toLowerCase() === query);
    const target = exactMatch ?? this.searchResults[0];
    if (target) {
      this.selectFromSearch(target);
    }
  }

  closeSearch(): void {
    this.searchFocused = false;
  }

  clearSearch(): void {
    this.searchQuery = '';
    this.searchResults = [];
  }

  selectFromSearch(node: EnrichedGenreNode): void {
    this.searchQuery = node.id;
    this.searchResults = [];
    this.searchFocused = false;
    this.selectNode(node, true);
  }

  selectNode(node: EnrichedGenreNode | null, focusCamera = true): void {
    if (!node) {
      this.clearSelection();
      return;
    }

    const resolved = this.nodeMap.get(node.id) ?? node;
    this.selectedNode = resolved;
    this.selectedNeighbors = this.computeNeighbors(resolved.id);
    const { artists, tracks } = this.findGenreMatches(resolved.id);
    this.matchingArtists = artists;
    this.matchingTracks = tracks;
    this.updateGraphAppearance();

    if (focusCamera) {
      this.focusCameraOnNode(resolved);
    }
  }

  clearSelection(): void {
    if (!this.selectedNode) {
      return;
    }
    this.selectedNode = null;
    this.selectedNeighbors = [];
    this.matchingArtists = [];
    this.matchingTracks = [];
    this.updateGraphAppearance();
  }

  resetView(): void {
    this.selectedNode = null;
    this.hoveredNode = null;
    this.selectedNeighbors = [];
    this.matchingArtists = [];
    this.matchingTracks = [];
    this.searchQuery = '';
    this.searchResults = [];
    this.searchFocused = false;
    this.updateGraphAppearance();
    this.graph?.zoomToFit?.(600, 40);
  }

  formatCount(value: number): string {
    return value.toLocaleString('en-US');
  }

  shouldShowLabel(nodeId: string): boolean {
    const focused = this.hoveredNode ?? this.selectedNode;
    if (!focused) {
      return this.hubNodeIds.has(nodeId);
    }
    if (nodeId === focused.id || nodeId === this.selectedNode?.id) {
      return true;
    }
    const neighbors = this.adjacencyMap.get(focused.id);
    if (!neighbors || !neighbors.has(nodeId)) {
      return false;
    }
    if (neighbors.size <= MAX_NEIGHBOR_LABELS) {
      return true;
    }
    // Cap neighbor labels on super-hubs to the highest-degree neighbors.
    const topNeighbors = this.computeNeighbors(
      focused.id,
      MAX_NEIGHBOR_LABELS
    );
    return topNeighbors.some((n) => n.id === nodeId);
  }

  private loadGenreGraphData(): GenreGraphData | null {
    const direct =
      this.generalUtils.loadItemsFromLocalStorage<GenreGraphData>(
        'genreGraphData'
      );
    if (direct.status === Status.SUCCESS && direct.data?.[0]?.nodes?.length) {
      return direct.data[0];
    }

    const userDataRes =
      this.generalUtils.loadItemsFromLocalStorage<UserData>('userData');
    if (
      userDataRes.status === Status.SUCCESS &&
      userDataRes.data?.[0]?.genreGraphData?.nodes?.length
    ) {
      return userDataRes.data[0].genreGraphData;
    }

    return null;
  }

  private loadArtistGenres(): ArtistGenreEntry[] {
    const byKey = new Map<string, ArtistGenreEntry>();

    const register = (raw: unknown): void => {
      if (!raw || typeof raw !== 'object') {
        return;
      }
      const entry = raw as { id?: unknown; name?: unknown; genres?: unknown };
      const genres = Array.isArray(entry.genres)
        ? entry.genres.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
        : [];
      if (genres.length === 0) {
        return;
      }
      const id = typeof entry.id === 'string' ? entry.id : '';
      const name = typeof entry.name === 'string' ? entry.name : '';
      const key = id || name.toLowerCase();
      if (!key) {
        return;
      }
      if (!byKey.has(key)) {
        byKey.set(key, { id, name, genres });
      }
    };

    const cached =
      this.generalUtils.loadItemsFromLocalStorage<ArtistGenreEntry>(
        'artistGenres'
      );
    if (cached.status === Status.SUCCESS && Array.isArray(cached.data)) {
      for (const item of cached.data) {
        register(item);
      }
    }

    const userDataRes =
      this.generalUtils.loadItemsFromLocalStorage<UserData>('userData');
    if (
      userDataRes.status === Status.SUCCESS &&
      Array.isArray(userDataRes.data?.[0]?.topArtists)
    ) {
      for (const artist of userDataRes.data[0].topArtists as Artist[]) {
        register(artist);
      }
    }

    return Array.from(byKey.values());
  }

  private loadLibraryTracks(): NormalizedTrack[] {
    const rawItems: unknown[] = [];

    const savedRes =
      this.generalUtils.loadItemsFromLocalStorage<TrackDetails>('savedTracks');
    if (savedRes.status === Status.SUCCESS && Array.isArray(savedRes.data)) {
      rawItems.push(...savedRes.data);
    }

    const userDataRes =
      this.generalUtils.loadItemsFromLocalStorage<UserData>('userData');
    if (
      userDataRes.status === Status.SUCCESS &&
      Array.isArray(userDataRes.data?.[0]?.topTracks)
    ) {
      rawItems.push(...userDataRes.data[0].topTracks);
    }

    const seen = new Set<string>();
    const tracks: NormalizedTrack[] = [];

    for (const item of rawItems) {
      if (!item || typeof item !== 'object') {
        continue;
      }
      const unwrapped =
        (item as { track?: unknown }).track &&
        typeof (item as { track?: unknown }).track === 'object'
          ? ((item as { track: Record<string, unknown> }).track)
          : (item as Record<string, unknown>);

      const title = typeof unwrapped['name'] === 'string' ? unwrapped['name'].trim() : '';
      if (!title) {
        continue;
      }

      const rawArtists = Array.isArray(unwrapped['artists'])
        ? (unwrapped['artists'] as Array<{ id?: unknown; name?: unknown }>)
        : [];
      const artistIds = rawArtists
        .map((a) => (typeof a?.id === 'string' ? a.id : ''))
        .filter(Boolean);
      const artistNames = rawArtists
        .map((a) => (typeof a?.name === 'string' ? a.name.trim() : ''))
        .filter(Boolean);

      const id =
        typeof unwrapped['id'] === 'string' && unwrapped['id']
          ? unwrapped['id']
          : `${title.toLowerCase()}::${artistNames.join(',').toLowerCase()}`;
      if (seen.has(id)) {
        continue;
      }
      seen.add(id);

      const durationMs =
        typeof unwrapped['duration_ms'] === 'number' &&
        Number.isFinite(unwrapped['duration_ms']) &&
        unwrapped['duration_ms'] > 0
          ? unwrapped['duration_ms']
          : 0;

      tracks.push({
        id,
        title,
        artistIds,
        artistNames,
        duration: durationMs > 0 ? this.formatDuration(durationMs) : '',
      });
    }

    return tracks;
  }

  private formatDuration(ms: number): string {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }

  private buildArtistGenreOccurrenceMap(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const artist of this.artistGenres) {
      const seenForArtist = new Set<string>();
      for (const rawGenre of artist.genres) {
        const normalized = normalizeGenreKey(rawGenre);
        if (!normalized || seenForArtist.has(normalized)) {
          continue;
        }
        seenForArtist.add(normalized);
        counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
      }
    }
    return counts;
  }

  private processGraphData(rawData: GenreGraphData): void {
    const rawNodes = rawData.nodes ?? [];
    const rawLinks: GenreLink[] = Array.isArray(rawData.links)
      ? rawData.links
      : [];

    const validIds = new Set<string>();
    const uniqueNodeIds: string[] = [];
    const rawNodeById = new Map<string, GenreNode>();
    for (const node of rawNodes) {
      if (node?.id && !validIds.has(node.id)) {
        validIds.add(node.id);
        uniqueNodeIds.push(node.id);
        rawNodeById.set(node.id, node);
      }
    }

    const adjacency = new Map<string, Set<string>>();
    for (const id of uniqueNodeIds) {
      adjacency.set(id, new Set<string>());
    }

    const cleanLinks: EnrichedGenreLink[] = [];
    for (const link of rawLinks) {
      const s = resolveEndpointId(link.source as string | NodeObject);
      const t = resolveEndpointId(link.target as string | NodeObject);
      if (s && t && s !== t && validIds.has(s) && validIds.has(t)) {
        adjacency.get(s)!.add(t);
        adjacency.get(t)!.add(s);
        cleanLinks.push({
          source: s,
          target: t,
          lineWeight: typeof link.lineWeight === 'number' ? link.lineWeight : 1,
        });
      }
    }

    // Sort deterministically by degree descending, then alphabetically.
    const sortedIds = [...uniqueNodeIds].sort((a, b) => {
      const diff = (adjacency.get(b)?.size ?? 0) - (adjacency.get(a)?.size ?? 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    const clusterById = this.assignDeterministicClusters(sortedIds, adjacency);

    const artistGenreCounts = this.buildArtistGenreOccurrenceMap();
    const explicitOrMatchedCounts = new Map<string, number>();
    let hasAnyOccurrenceMatch = false;

    for (const id of sortedIds) {
      const rawCount = rawNodeById.get(id)?.count;
      if (isPositiveFiniteCount(rawCount)) {
        explicitOrMatchedCounts.set(id, rawCount);
        hasAnyOccurrenceMatch = true;
        continue;
      }

      const artistCount = artistGenreCounts.get(normalizeGenreKey(id)) ?? 0;
      explicitOrMatchedCounts.set(id, artistCount);
      if (artistCount > 0) {
        hasAnyOccurrenceMatch = true;
      }
    }

    const occurrenceById = new Map<string, number>();
    let minOccurrence = Infinity;
    let maxOccurrence = 0;
    for (const id of sortedIds) {
      const degree = adjacency.get(id)?.size ?? 0;
      const occurrenceCount = hasAnyOccurrenceMatch
        ? (explicitOrMatchedCounts.get(id) ?? 0)
        : Math.max(1, degree);
      occurrenceById.set(id, occurrenceCount);
      if (occurrenceCount < minOccurrence) {
        minOccurrence = occurrenceCount;
      }
      if (occurrenceCount > maxOccurrence) {
        maxOccurrence = occurrenceCount;
      }
    }
    if (!Number.isFinite(minOccurrence)) {
      minOccurrence = 0;
    }

    const hubCount =
      sortedIds.length <= 12
        ? sortedIds.length
        : Math.min(12, Math.max(5, Math.ceil(sortedIds.length * 0.08)));

    const hubSet = new Set<string>();
    for (let i = 0; i < sortedIds.length && hubSet.size < hubCount; i++) {
      const id = sortedIds[i];
      if ((adjacency.get(id)?.size ?? 0) > 0 || sortedIds.length <= 12) {
        hubSet.add(id);
      }
    }

    const paletteLen = CONSTELLATION_PALETTE.length;
    const enrichedNodes: EnrichedGenreNode[] = sortedIds.map((id) => {
      const degree = adjacency.get(id)?.size ?? 0;
      const occurrenceCount = occurrenceById.get(id) ?? 0;
      const cluster = clusterById.get(id) ?? 0;
      const color = CONSTELLATION_PALETTE[cluster % paletteLen];
      const val = computeOccurrenceNodeVal(
        occurrenceCount,
        minOccurrence,
        maxOccurrence
      );
      return {
        id,
        degree,
        occurrenceCount,
        cluster,
        color,
        val,
        isHub: hubSet.has(id),
      };
    });

    this.nodes = enrichedNodes;
    this.links = cleanLinks;
    this.adjacencyMap = adjacency;
    this.hubNodeIds = hubSet;
    this.nodeMap = new Map(enrichedNodes.map((n) => [n.id, n]));
    this.nodeCount = enrichedNodes.length;
    this.linkCount = cleanLinks.length;
  }

  private assignDeterministicClusters(
    sortedIds: string[],
    adjacency: Map<string, Set<string>>
  ): Map<string, number> {
    const paletteLen = CONSTELLATION_PALETTE.length;
    const clusterById = new Map<string, number>();
    const componentSizes: number[] = [];
    let nextCluster = 0;

    for (const id of sortedIds) {
      if (clusterById.has(id)) {
        continue;
      }
      const queue: string[] = [id];
      clusterById.set(id, nextCluster);
      let size = 0;

      while (queue.length > 0) {
        const current = queue.shift()!;
        size++;
        const neighbors = adjacency.get(current);
        if (neighbors) {
          for (const neighbor of neighbors) {
            if (!clusterById.has(neighbor)) {
              clusterById.set(neighbor, nextCluster);
              queue.push(neighbor);
            }
          }
        }
      }

      componentSizes.push(size);
      nextCluster++;
    }

    // If one large connected component dominates, partition around top hubs so clusters stay distinct.
    const largestComponent =
      componentSizes.length > 0 ? Math.max(...componentSizes) : 0;
    if (
      largestComponent >= paletteLen * 2 &&
      largestComponent > sortedIds.length * 0.8
    ) {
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
        const neighbors = adjacency.get(current);
        if (neighbors) {
          for (const neighbor of neighbors) {
            if (!partitioned.has(neighbor)) {
              partitioned.set(neighbor, currentCluster);
              queue.push(neighbor);
            }
          }
        }
      }

      for (let i = 0; i < sortedIds.length; i++) {
        if (!partitioned.has(sortedIds[i])) {
          partitioned.set(sortedIds[i], i % paletteLen);
        }
      }

      return partitioned;
    }

    return clusterById;
  }

  private initializeGraph(container: HTMLElement): void {
    this.ngZone.runOutsideAngular(() => {
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;

      const graph = this.createForceGraph(container)
        .width(width)
        .height(height)
        .backgroundColor(GRAPH_BG_HEX)
        .showNavInfo(false)
        .enableNodeDrag(false)
        .nodeVal((node) => node.val)
        .nodeRelSize(NODE_REL_SIZE)
        .nodeResolution(20)
        .nodeOpacity(0.92)
        .nodeColor((node) => this.getNodeColor(node))
        .nodeThreeObjectExtend(true)
        .nodeThreeObject(
          (node: EnrichedGenreNode) =>
            this.getOrCreateNodeLabel(node) as unknown as never
        )
        .linkColor((link) => this.getLinkColor(link))
        .linkWidth((link) => this.getLinkWidth(link))
        .linkOpacity(0.55)
        .onNodeClick((node) => {
          this.ngZone.run(() => this.selectNode(node, true));
        })
        .onNodeHover((node) => {
          container.style.cursor = node ? 'pointer' : 'grab';
          this.ngZone.run(() => this.handleNodeHover(node));
        })
        .onBackgroundClick(() => {
          this.ngZone.run(() => this.clearSelection());
        })
        .onEngineStop(() => {
          this.ngZone.run(() => this.tryApplyDeepLink(true));
        })
        .graphData({
          nodes: this.nodes,
          links: this.links,
        });

      this.graph = graph;

      if (typeof window !== 'undefined') {
        window.addEventListener('resize', this.handleWindowResize);
        this.resizeListenerBound = true;
      }

      if (this.pendingDeepLinkGenre) {
        this.deepLinkTimer = setTimeout(() => {
          this.ngZone.run(() => this.tryApplyDeepLink(true));
        }, 650);
      }
    });
  }

  private handleNodeHover(node: EnrichedGenreNode | null): void {
    const nextId = node?.id ?? null;
    const prevId = this.hoveredNode?.id ?? null;
    if (nextId === prevId) {
      return;
    }
    this.hoveredNode = node ? (this.nodeMap.get(node.id) ?? node) : null;
    this.updateGraphAppearance();
  }

  private getNodeColor(node: EnrichedGenreNode): string {
    const focused = this.hoveredNode ?? this.selectedNode;
    if (!focused) {
      return node.color;
    }
    if (
      node.id === focused.id ||
      node.id === this.selectedNode?.id ||
      this.adjacencyMap.get(focused.id)?.has(node.id)
    ) {
      return node.color;
    }
    return dimHexColor(node.color, 0.2);
  }

  private getLinkColor(link: EnrichedGenreLink): string {
    const sourceId = resolveEndpointId(link.source);
    const targetId = resolveEndpointId(link.target);
    const focused = this.hoveredNode ?? this.selectedNode;

    if (!focused) {
      const sourceNode = this.nodeMap.get(sourceId);
      return dimHexColor(sourceNode?.color ?? '#38BDF8', 0.36);
    }

    if (sourceId === focused.id || targetId === focused.id) {
      return focused.color;
    }
    return DIM_LINK_COLOR;
  }

  private getLinkWidth(link: EnrichedGenreLink): number {
    const sourceId = resolveEndpointId(link.source);
    const targetId = resolveEndpointId(link.target);
    const focused = this.hoveredNode ?? this.selectedNode;

    if (!focused) {
      return Math.min(1.5, Math.max(0.35, (link.lineWeight || 1) * 0.45));
    }
    if (sourceId === focused.id || targetId === focused.id) {
      return 1.8;
    }
    return 0.2;
  }

  private getOrCreateNodeLabel(node: EnrichedGenreNode): SpriteText {
    let sprite = this.spriteCache.get(node.id);
    if (!sprite) {
      sprite = new SpriteText(node.id);
      sprite.fontFace = 'Inter, -apple-system, BlinkMacSystemFont, sans-serif';
      sprite.fontSize = 90;
      sprite.backgroundColor = false;
      sprite.padding = 0;
      const spriteObj = sprite as unknown as {
        material?: { depthWrite: boolean; depthTest: boolean };
        position?: { set: (x: number, y: number, z: number) => void };
      };
      if (spriteObj.material) {
        spriteObj.material.depthWrite = false;
        spriteObj.material.depthTest = false;
      }
      const nodeRadius = Math.cbrt(node.val) * NODE_REL_SIZE;
      spriteObj.position?.set(0, -(nodeRadius + 7), 0);
      this.spriteCache.set(node.id, sprite);
    }

    this.applySpriteState(node.id, sprite);
    return sprite;
  }

  private applySpriteState(nodeId: string, sprite: SpriteText): void {
    const visible = this.shouldShowLabel(nodeId);
    const spriteObj = sprite as unknown as {
      visible?: boolean;
      renderOrder?: number;
    };
    spriteObj.visible = visible;
    if (!visible) {
      return;
    }

    const isPrimary =
      nodeId === this.selectedNode?.id || nodeId === this.hoveredNode?.id;
    const desiredEmphasis: 'primary' | 'secondary' = isPrimary
      ? 'primary'
      : 'secondary';
    spriteObj.renderOrder = isPrimary ? 1000 : 998;

    if (this.spriteEmphasis.get(nodeId) !== desiredEmphasis) {
      sprite.color = isPrimary ? '#FFFFFF' : 'rgba(226, 232, 240, 0.52)';
      sprite.textHeight = isPrimary ? 9.5 : 5.4;
      sprite.fontWeight = isPrimary ? '600' : '300';
      this.spriteEmphasis.set(nodeId, desiredEmphasis);
    }
  }

  private updateGraphAppearance(): void {
    if (!this.graph) {
      return;
    }
    this.graph
      .nodeColor((node) => this.getNodeColor(node))
      .linkColor((link) => this.getLinkColor(link))
      .linkWidth((link) => this.getLinkWidth(link));

    for (const [nodeId, sprite] of this.spriteCache.entries()) {
      this.applySpriteState(nodeId, sprite);
    }
  }

  private focusCameraOnNode(node: EnrichedGenreNode): void {
    if (!this.graph) {
      return;
    }
    const x = typeof node.x === 'number' && Number.isFinite(node.x) ? node.x : 0;
    const y = typeof node.y === 'number' && Number.isFinite(node.y) ? node.y : 0;
    const z = typeof node.z === 'number' && Number.isFinite(node.z) ? node.z : 0;

    const distance = 155;
    const dist = Math.hypot(x, y, z);
    const targetPos =
      dist > 0.001
        ? {
            x: x * (1 + distance / dist),
            y: y * (1 + distance / dist),
            z: z * (1 + distance / dist),
          }
        : { x: 0, y: 0, z: distance };

    this.graph.cameraPosition(targetPos, { x, y, z }, 800);
  }

  private tryApplyDeepLink(allowZeroCoords: boolean): void {
    if (!this.pendingDeepLinkGenre || this.hasFlownToDeepLink) {
      return;
    }

    const query = this.pendingDeepLinkGenre.toLowerCase();
    const target =
      this.nodeMap.get(this.pendingDeepLinkGenre) ??
      this.nodes.find((n) => n.id.toLowerCase() === query);

    if (!target) {
      this.pendingDeepLinkGenre = null;
      return;
    }

    const hasCoords =
      typeof target.x === 'number' &&
      typeof target.y === 'number' &&
      typeof target.z === 'number' &&
      (Math.abs(target.x) > 0.001 ||
        Math.abs(target.y) > 0.001 ||
        Math.abs(target.z) > 0.001);

    if (!hasCoords && !allowZeroCoords) {
      // Select immediately so inspector opens right away; fly once positioned.
      this.selectNode(target, false);
      return;
    }

    this.hasFlownToDeepLink = true;
    this.pendingDeepLinkGenre = null;
    this.selectNode(target, true);
  }

  private updateSearchResults(): void {
    const query = this.searchQuery.trim().toLowerCase();
    if (!query) {
      this.searchResults = [];
      return;
    }

    const startsWithMatches: EnrichedGenreNode[] = [];
    const containsMatches: EnrichedGenreNode[] = [];

    for (const node of this.nodes) {
      const lower = node.id.toLowerCase();
      if (lower.startsWith(query)) {
        startsWithMatches.push(node);
      } else if (lower.includes(query)) {
        containsMatches.push(node);
      }
    }

    this.searchResults = [...startsWithMatches, ...containsMatches].slice(
      0,
      MAX_SEARCH_RESULTS
    );
  }

  private computeNeighbors(
    nodeId: string,
    limit = MAX_INSPECTOR_NEIGHBORS
  ): EnrichedGenreNode[] {
    const neighborIds = this.adjacencyMap.get(nodeId);
    if (!neighborIds || neighborIds.size === 0) {
      return [];
    }

    const neighbors: EnrichedGenreNode[] = [];
    for (const id of neighborIds) {
      const neighbor = this.nodeMap.get(id);
      if (neighbor) {
        neighbors.push(neighbor);
      }
    }

    neighbors.sort((a, b) => {
      const diff = b.degree - a.degree;
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

    return neighbors.slice(0, limit);
  }

  private findGenreMatches(genreId: string): {
    artists: string[];
    tracks: GenreTrackSummary[];
  } {
    const target = normalizeGenreKey(genreId);
    const matchedArtists: string[] = [];
    const matchedArtistIds = new Set<string>();
    const matchedArtistNames = new Set<string>();

    for (const artist of this.artistGenres) {
      if (artist.genres.some((g) => normalizeGenreKey(g) === target)) {
        if (artist.id) {
          matchedArtistIds.add(artist.id);
        }
        if (artist.name) {
          matchedArtistNames.add(artist.name.toLowerCase());
          if (!matchedArtists.includes(artist.name)) {
            matchedArtists.push(artist.name);
          }
        }
      }
    }

    const matchedTracks: GenreTrackSummary[] = [];
    if (matchedArtistIds.size > 0 || matchedArtistNames.size > 0) {
      for (const track of this.libraryTracks) {
        const byId = track.artistIds.some((id) => matchedArtistIds.has(id));
        const byName =
          !byId &&
          track.artistNames.some((n) => matchedArtistNames.has(n.toLowerCase()));
        if (byId || byName) {
          matchedTracks.push({
            id: track.id,
            title: track.title,
            artists: track.artistNames.join(', '),
            duration: track.duration,
          });
        }
      }
    }

    return { artists: matchedArtists, tracks: matchedTracks };
  }
}
