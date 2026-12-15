import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import { GenreGraphData, GenreLink } from '../../../core/d3/interfaces';

export const CONSTELLATION_PALETTE = [
  '#1DB954',
  '#38BDF8',
  '#F59E0B',
  '#EC4899',
  '#A78BFA',
  '#FB7185',
] as const;

interface Point3D {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  color: string;
  isHub: boolean;
}

interface Edge3D {
  sourceIdx: number;
  targetIdx: number;
  color: string;
  weight: number;
}

interface ProjectedPoint {
  x: number;
  y: number;
  z: number;
  scale: number;
  radius: number;
  color: string;
  isHub: boolean;
}

const MAX_SAMPLED_NODES = 72;
const MAX_SAMPLED_LINKS = 160;

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveEndpointId(endpoint: string | { id: string }): string {
  return typeof endpoint === 'string' ? endpoint : endpoint.id;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

@Component({
  selector: 'app-constellation-preview',
  standalone: true,
  template: `<canvas #canvas class="constellation-canvas" [style.opacity]="opacity"></canvas>`,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        height: 100%;
        overflow: hidden;
        pointer-events: none;
      }

      .constellation-canvas {
        display: block;
        width: 100%;
        height: 100%;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConstellationPreviewComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() graphData: GenreGraphData | null = null;
  @Input() opacity: number = 0.42;
  @Input() scale: number = 1.0;

  @ViewChild('canvas', { static: true })
  private canvasRef!: ElementRef<HTMLCanvasElement>;

  private readonly hostRef = inject(ElementRef<HTMLElement>);
  private readonly ngZone = inject(NgZone);

  private ctx: CanvasRenderingContext2D | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private reducedMotionQuery: MediaQueryList | null = null;
  private prefersReducedMotion = false;

  private width = 0;
  private height = 0;
  private angleY = 0.4;
  private angleX = 0.24;
  private lastTimestamp = 0;

  private points: Point3D[] = [];
  private edges: Edge3D[] = [];

  private readonly handleMotionPreferenceChange = (event: MediaQueryListEvent): void => {
    this.prefersReducedMotion = event.matches;
    if (this.prefersReducedMotion) {
      this.stopLoop();
      this.renderFrame();
    } else if (this.ctx) {
      this.startLoop();
    }
  };

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['graphData']) {
      this.rebuildScene();
      if (this.ctx) {
        this.renderFrame();
      }
    } else if (changes['scale'] && this.ctx && this.prefersReducedMotion) {
      this.renderFrame();
    }
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef.nativeElement;
    this.ctx = canvas.getContext('2d');

    if (this.points.length === 0) {
      this.rebuildScene();
    }

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.prefersReducedMotion = this.reducedMotionQuery.matches;
      this.reducedMotionQuery.addEventListener?.('change', this.handleMotionPreferenceChange);
    }

    this.ngZone.runOutsideAngular(() => {
      this.updateCanvasSize();

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => {
          this.updateCanvasSize();
          this.renderFrame();
        });
        this.resizeObserver.observe(this.hostRef.nativeElement);
      }

      this.renderFrame();
      if (!this.prefersReducedMotion) {
        this.startLoop();
      }
    });
  }

  ngOnDestroy(): void {
    this.stopLoop();

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }

    if (this.reducedMotionQuery) {
      this.reducedMotionQuery.removeEventListener?.('change', this.handleMotionPreferenceChange);
      this.reducedMotionQuery = null;
    }

    this.ctx = null;
  }

  private startLoop(): void {
    if (this.rafId !== null || this.prefersReducedMotion) {
      return;
    }

    this.lastTimestamp = 0;
    const tick = (timestamp: number): void => {
      const dt = this.lastTimestamp === 0 ? 16 : Math.min(timestamp - this.lastTimestamp, 50);
      this.lastTimestamp = timestamp;

      this.angleY += dt * 0.00014;
      this.angleX = 0.24 + Math.sin(this.angleY * 0.5) * 0.08;

      this.renderFrame();
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private updateCanvasSize(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas || !this.ctx) {
      return;
    }

    const rect = this.hostRef.nativeElement.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.floor(rect.width || canvas.clientWidth || 300));
    const cssHeight = Math.max(1, Math.floor(rect.height || canvas.clientHeight || 150));
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

    this.width = cssWidth;
    this.height = cssHeight;

    const targetWidth = Math.round(cssWidth * dpr);
    const targetHeight = Math.round(cssHeight * dpr);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private rebuildScene(): void {
    if (this.graphData && this.graphData.nodes?.length > 0) {
      this.buildFromGraphData(this.graphData);
    } else {
      this.buildAmbientFallback();
    }
  }

  private buildAmbientFallback(): void {
    const clusterCount = CONSTELLATION_PALETTE.length;
    const nodesPerCluster = 8;
    const points: Point3D[] = [];
    const edges: Edge3D[] = [];
    const rand = createSeededRandom(0x57a71f7);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (let c = 0; c < clusterCount; c++) {
      const yBase = 1 - (c / (clusterCount - 1)) * 1.4 - 0.15;
      const rRing = Math.sqrt(Math.max(0.1, 1 - yBase * yBase));
      const theta = goldenAngle * c * 2.1;
      const cx = Math.cos(theta) * rRing * 0.62;
      const cy = yBase * 0.52;
      const cz = Math.sin(theta) * rRing * 0.62;
      const color = CONSTELLATION_PALETTE[c];

      const clusterStartIdx = points.length;
      for (let i = 0; i < nodesPerCluster; i++) {
        const isHub = i === 0;
        const spread = isHub ? 0.05 : 0.22 + rand() * 0.24;
        const phi = rand() * Math.PI * 2;
        const cosTilt = rand() * 2 - 1;
        const sinTilt = Math.sqrt(Math.max(0, 1 - cosTilt * cosTilt));

        points.push({
          id: `ambient-${c}-${i}`,
          x: cx + Math.cos(phi) * sinTilt * spread,
          y: cy + cosTilt * spread * 0.85,
          z: cz + Math.sin(phi) * sinTilt * spread,
          radius: isHub ? 3.8 : 1.7 + rand() * 1.3,
          color,
          isHub,
        });

        const nodeIdx = clusterStartIdx + i;
        if (i > 0) {
          edges.push({
            sourceIdx: clusterStartIdx,
            targetIdx: nodeIdx,
            color,
            weight: 1,
          });
          if (i > 1 && rand() > 0.45) {
            edges.push({
              sourceIdx: nodeIdx - 1,
              targetIdx: nodeIdx,
              color,
              weight: 0.7,
            });
          }
        }
      }
    }

    // Add gentle bridge links between neighboring clusters.
    for (let c = 0; c < clusterCount; c++) {
      const next = (c + 1) % clusterCount;
      const sourceIdx = c * nodesPerCluster;
      const targetIdx = next * nodesPerCluster;
      edges.push({
        sourceIdx,
        targetIdx,
        color: CONSTELLATION_PALETTE[c],
        weight: 0.55,
      });

      const secondarySource = c * nodesPerCluster + 2;
      const secondaryTarget = ((c + 2) % clusterCount) * nodesPerCluster + 3;
      edges.push({
        sourceIdx: secondarySource,
        targetIdx: secondaryTarget,
        color: CONSTELLATION_PALETTE[c],
        weight: 0.35,
      });
    }

    this.points = points;
    this.edges = edges;
  }

  private buildFromGraphData(data: GenreGraphData): void {
    const rawLinks: GenreLink[] = Array.isArray(data.links) ? data.links : [];
    const degreeMap = new Map<string, number>();

    for (const node of data.nodes) {
      degreeMap.set(node.id, 0);
    }

    for (const link of rawLinks) {
      const s = resolveEndpointId(link.source as string | { id: string });
      const t = resolveEndpointId(link.target as string | { id: string });
      if (degreeMap.has(s) && degreeMap.has(t) && s !== t) {
        degreeMap.set(s, (degreeMap.get(s) ?? 0) + 1);
        degreeMap.set(t, (degreeMap.get(t) ?? 0) + 1);
      }
    }

    // Prioritize higher-degree hubs deterministically when sampling large graphs.
    const sortedNodes = [...data.nodes].sort((a, b) => {
      const diff = (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0);
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
    const sampledNodes = sortedNodes.slice(0, MAX_SAMPLED_NODES);
    const indexById = new Map<string, number>();
    sampledNodes.forEach((node, idx) => indexById.set(node.id, idx));

    const adjacency: number[][] = Array.from({ length: sampledNodes.length }, () => []);
    const sampledEdges: { s: number; t: number; weight: number }[] = [];

    for (const link of rawLinks) {
      if (sampledEdges.length >= MAX_SAMPLED_LINKS) {
        break;
      }
      const sIdx = indexById.get(resolveEndpointId(link.source as string | { id: string }));
      const tIdx = indexById.get(resolveEndpointId(link.target as string | { id: string }));
      if (sIdx !== undefined && tIdx !== undefined && sIdx !== tIdx) {
        adjacency[sIdx].push(tIdx);
        adjacency[tIdx].push(sIdx);
        sampledEdges.push({ s: sIdx, t: tIdx, weight: Math.max(0.4, Math.min(link.lineWeight || 1, 3)) });
      }
    }

    const clusterIds = this.assignDeterministicClusters(sampledNodes.length, adjacency);
    const maxDegree = Math.max(1, ...sampledNodes.map((n) => degreeMap.get(n.id) ?? 0));
    const paletteLen = CONSTELLATION_PALETTE.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    const points: Point3D[] = sampledNodes.map((node, idx) => {
      const cluster = clusterIds[idx] % paletteLen;
      const color = CONSTELLATION_PALETTE[cluster];
      const degree = degreeMap.get(node.id) ?? 0;
      const degreeRatio = degree / maxDegree;

      const yBase = 1 - (cluster / Math.max(1, paletteLen - 1)) * 1.3 - 0.15;
      const rRing = Math.sqrt(Math.max(0.12, 1 - yBase * yBase));
      const theta = goldenAngle * cluster * 2.2;
      const cx = Math.cos(theta) * rRing * 0.58;
      const cy = yBase * 0.48;
      const cz = Math.sin(theta) * rRing * 0.58;

      const rand = createSeededRandom(hashString(node.id));
      const spread = 0.12 + (1 - degreeRatio) * 0.34;
      const phi = rand() * Math.PI * 2;
      const cosTilt = rand() * 2 - 1;
      const sinTilt = Math.sqrt(Math.max(0, 1 - cosTilt * cosTilt));

      return {
        id: node.id,
        x: cx + Math.cos(phi) * sinTilt * spread,
        y: cy + cosTilt * spread * 0.85,
        z: cz + Math.sin(phi) * sinTilt * spread,
        radius: 1.8 + degreeRatio * 2.8,
        color,
        isHub: degreeRatio >= 0.55 || idx < 6,
      };
    });

    const edges: Edge3D[] = sampledEdges.map((edge) => ({
      sourceIdx: edge.s,
      targetIdx: edge.t,
      color: points[edge.s].color,
      weight: edge.weight,
    }));

    this.points = points;
    this.edges = edges;
  }

  private assignDeterministicClusters(nodeCount: number, adjacency: number[][]): number[] {
    const paletteLen = CONSTELLATION_PALETTE.length;
    const clusters = new Array<number>(nodeCount).fill(-1);
    const componentSizes: number[] = [];
    let nextCluster = 0;

    for (let i = 0; i < nodeCount; i++) {
      if (clusters[i] !== -1) {
        continue;
      }
      const queue: number[] = [i];
      clusters[i] = nextCluster;
      let size = 0;
      while (queue.length > 0) {
        const current = queue.shift()!;
        size++;
        for (const neighbor of adjacency[current]) {
          if (clusters[neighbor] === -1) {
            clusters[neighbor] = nextCluster;
            queue.push(neighbor);
          }
        }
      }
      componentSizes.push(size);
      nextCluster++;
    }

    // If a single connected component dominates, partition around top hubs so clusters stay visually distinct.
    const largestComponent = componentSizes.length > 0 ? Math.max(...componentSizes) : 0;
    if (nodeCount >= paletteLen && largestComponent > nodeCount * 0.65) {
      const seedCount = Math.min(paletteLen, nodeCount);
      const partitioned = new Array<number>(nodeCount).fill(-1);
      const queue: number[] = [];

      for (let seed = 0; seed < seedCount; seed++) {
        partitioned[seed] = seed;
        queue.push(seed);
      }

      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const neighbor of adjacency[current]) {
          if (partitioned[neighbor] === -1) {
            partitioned[neighbor] = partitioned[current];
            queue.push(neighbor);
          }
        }
      }

      for (let i = 0; i < nodeCount; i++) {
        if (partitioned[i] === -1) {
          partitioned[i] = i % paletteLen;
        }
      }
      return partitioned;
    }

    return clusters;
  }

  private renderFrame(): void {
    const ctx = this.ctx;
    if (!ctx || this.width <= 0 || this.height <= 0) {
      return;
    }

    ctx.clearRect(0, 0, this.width, this.height);

    const cosY = Math.cos(this.angleY);
    const sinY = Math.sin(this.angleY);
    const cosX = Math.cos(this.angleX);
    const sinX = Math.sin(this.angleX);

    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const baseRadius = Math.min(this.width, this.height) * 0.44 * this.scale;
    const fov = 3.2;

    const projected: ProjectedPoint[] = this.points.map((pt) => {
      const x1 = pt.x * cosY - pt.z * sinY;
      const z1 = pt.x * sinY + pt.z * cosY;
      const y2 = pt.y * cosX - z1 * sinX;
      const z2 = pt.y * sinX + z1 * cosX;

      const perspective = fov / (fov + z2 + 1.35);
      return {
        x: cx + x1 * baseRadius * perspective,
        y: cy + y2 * baseRadius * perspective,
        z: z2,
        scale: perspective,
        radius: pt.radius * perspective,
        color: pt.color,
        isHub: pt.isHub,
      };
    });

    // Draw edges first with depth-attenuated hairline strokes.
    ctx.lineCap = 'round';
    for (const edge of this.edges) {
      const a = projected[edge.sourceIdx];
      const b = projected[edge.targetIdx];
      if (!a || !b) {
        continue;
      }

      const avgDepth = (a.scale + b.scale) * 0.5;
      const alpha = Math.max(0.06, Math.min(0.28, (avgDepth - 0.35) * 0.42));
      ctx.strokeStyle = hexToRgba(edge.color, alpha);
      ctx.lineWidth = Math.max(0.6, Math.min(1.2, edge.weight * 0.65));
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    // Draw nodes back-to-front for natural depth occlusion.
    const sortedIndices = projected
      .map((_, idx) => idx)
      .sort((a, b) => projected[b].z - projected[a].z);

    for (const idx of sortedIndices) {
      const pt = projected[idx];
      const depthAlpha = Math.max(0.25, Math.min(0.95, (pt.scale - 0.3) * 1.15));

      if (pt.isHub) {
        const glowRadius = pt.radius * 3.2;
        const gradient = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, glowRadius);
        gradient.addColorStop(0, hexToRgba(pt.color, depthAlpha * 0.45));
        gradient.addColorStop(1, hexToRgba(pt.color, 0));
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, glowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = hexToRgba(pt.color, depthAlpha);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, Math.max(1.1, pt.radius), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
