import { isPlatformBrowser } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Inject,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  PLATFORM_ID,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import { Theme } from '../../enums/theme.enum';

export interface WaveSettings {
  c2: number;
  damping: number;
  viscosity: number;
  wakeRadius: number;
  clickStrength: number;
  ambientBreath: number;
  cellW: number;
}

export const DEFAULT_WAVE_SETTINGS: WaveSettings = {
  c2: 0.085,
  damping: 0.989,
  viscosity: 0.008,
  wakeRadius: 5.2,
  clickStrength: 0.85,
  ambientBreath: 0.025,
  cellW: 7,
};

interface PaletteStop {
  t: number;
  r: number;
  g: number;
  b: number;
}

function buildPalette(stops: PaletteStop[]): string[] {
  const pal = new Array<string>(256);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s0 = stops[0];
    let s1 = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (t >= stops[j].t && t <= stops[j + 1].t) {
        s0 = stops[j];
        s1 = stops[j + 1];
        break;
      }
    }
    const f = (t - s0.t) / Math.max(0.0001, s1.t - s0.t);
    const r = Math.round(s0.r + (s1.r - s0.r) * f);
    const g = Math.round(s0.g + (s1.g - s0.g) * f);
    const b = Math.round(s0.b + (s1.b - s0.b) * f);
    pal[i] = `rgb(${r},${g},${b})`;
  }
  return pal;
}

const RAMP = ' .,:;-~=+*#';
const RAMP_LEN = RAMP.length;
const SHADE_LEVELS = 32;

const DARK_PALETTE = buildPalette([
  { t: 0.0, r: 4, g: 10, b: 22 },
  { t: 0.24, r: 8, g: 22, b: 48 },
  { t: 0.48, r: 16, g: 44, b: 92 },
  { t: 0.72, r: 28, g: 76, b: 148 },
  { t: 0.9, r: 58, g: 120, b: 204 },
  { t: 1.0, r: 118, g: 178, b: 242 },
]);

const LIGHT_PALETTE = buildPalette([
  { t: 0.0, r: 236, g: 242, b: 250 },
  { t: 0.25, r: 204, g: 220, b: 242 },
  { t: 0.5, r: 142, g: 178, b: 224 },
  { t: 0.75, r: 68, g: 122, b: 196 },
  { t: 1.0, r: 25, g: 74, b: 158 },
]);

@Component({
  selector: 'app-ascii-waves',
  standalone: true,
  templateUrl: './ascii-waves.component.html',
  styleUrl: './ascii-waves.component.scss',
})
export class AsciiWavesComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() theme: Theme = Theme.Dark;
  @Input() settings: WaveSettings = DEFAULT_WAVE_SETTINGS;
  @Output() fpsChange = new EventEmitter<number>();

  @ViewChild('waveCanvas', { static: true })
  private canvasRef!: ElementRef<HTMLCanvasElement>;

  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private reducedMotionQuery: MediaQueryList | null = null;
  private reducedMotion = false;

  // Off-screen absorbing sponge padding
  private readonly PAD = 14;

  // Offscreen glyph sprite atlas (11 glyphs x 32 quantized shades)
  private atlasCanvas: HTMLCanvasElement | null = null;
  private atlasLight: boolean | null = null;
  private atlasDpr = 0;
  private atlasFontPx = 0;
  private atlasTileW = 0;
  private atlasTileH = 0;

  private dpr = 1;
  private cols = 0;
  private rows = 0;
  private simCols = 0;
  private simRows = 0;
  private prev = new Float32Array(0);
  private curr = new Float32Array(0);
  private next = new Float32Array(0);
  private sponge = new Float32Array(0);

  private time = 0;
  private fpsFrames = 0;
  private fpsWindowStart = 0;
  private lastEmittedFps = -1;

  private readonly pointer = {
    active: false,
    down: false,
    x: -1,
    y: -1,
    px: -1,
    py: -1,
    vx: 0,
    vy: 0,
  };

  constructor(
    private ngZone: NgZone,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {}

  ngAfterViewInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const canvas = this.canvasRef.nativeElement;
    this.ctx = canvas.getContext('2d', { alpha: false });
    if (!this.ctx) {
      return;
    }

    this.ngZone.runOutsideAngular(() => {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.reducedMotionQuery.matches;

      window.addEventListener('resize', this.onResize);
      window.addEventListener('pointermove', this.onPointerMove);
      window.addEventListener('pointerdown', this.onPointerDown);
      window.addEventListener('pointerup', this.onPointerUp);
      document.addEventListener('pointerleave', this.onPointerLeave);
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.reducedMotionQuery.addEventListener('change', this.onReducedMotionChange);

      this.resize();
      if (this.reducedMotion) {
        this.render();
      } else {
        this.startLoop();
      }
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!this.ctx) return;

    if (changes['theme'] && !changes['theme'].firstChange) {
      this.ensureAtlas();
      if (this.reducedMotion) {
        this.render();
      }
    }

    if (changes['settings'] && !changes['settings'].firstChange) {
      const prevSettings = changes['settings'].previousValue as WaveSettings | undefined;
      if (!prevSettings || prevSettings.cellW !== this.settings.cellW) {
        this.resize();
      }
      if (this.reducedMotion) {
        this.render();
      }
    }
  }

  ngOnDestroy(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    this.stopLoop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    document.removeEventListener('pointerleave', this.onPointerLeave);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.reducedMotionQuery?.removeEventListener('change', this.onReducedMotionChange);
    if (this.atlasCanvas) {
      this.atlasCanvas.width = 0;
      this.atlasCanvas.height = 0;
      this.atlasCanvas = null;
    }
  }

  private get isLight(): boolean {
    return this.theme === Theme.Light;
  }

  private get cellW(): number {
    return Math.max(6, Math.min(14, Math.round(this.settings.cellW || 7)));
  }

  private get cellH(): number {
    return Math.round(this.cellW * (11 / 7));
  }

  private get fontPx(): number {
    return Math.max(9, Math.round(this.cellW * (10 / 7)));
  }

  private startLoop(): void {
    if (this.rafId !== null || this.reducedMotion || document.hidden) {
      return;
    }
    this.fpsFrames = 0;
    this.fpsWindowStart = 0;
    this.rafId = requestAnimationFrame(this.loop);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly loop = (now: number): void => {
    this.rafId = null;
    if (this.reducedMotion || document.hidden) {
      return;
    }

    if (this.fpsWindowStart === 0) {
      this.fpsWindowStart = now;
    }
    this.fpsFrames++;
    const elapsed = now - this.fpsWindowStart;
    if (elapsed >= 500) {
      const fps = Math.round((this.fpsFrames * 1000) / elapsed);
      this.fpsFrames = 0;
      this.fpsWindowStart = now;
      if (fps !== this.lastEmittedFps && this.fpsChange.observed) {
        this.lastEmittedFps = fps;
        this.ngZone.run(() => this.fpsChange.emit(fps));
      }
    }

    this.step();
    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  };

  private readonly onResize = (): void => {
    this.resize();
    if (this.reducedMotion) {
      this.render();
    }
  };

  private readonly onVisibilityChange = (): void => {
    if (document.hidden) {
      this.stopLoop();
    } else if (!this.reducedMotion) {
      this.startLoop();
    }
  };

  private readonly onReducedMotionChange = (e: MediaQueryListEvent): void => {
    this.reducedMotion = e.matches;
    if (this.reducedMotion) {
      this.stopLoop();
      this.curr.fill(0);
      this.prev.fill(0);
      this.next.fill(0);
      this.render();
    } else {
      this.startLoop();
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.reducedMotion) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('.settings-panel')) return;
    const { gx, gy } = this.toGrid(e.clientX, e.clientY);
    if (!this.pointer.active) {
      this.pointer.active = true;
      this.pointer.px = gx;
      this.pointer.py = gy;
    }
    this.pointer.x = gx;
    this.pointer.y = gy;
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.reducedMotion) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, label, .settings-panel')) return;
    const { gx, gy } = this.toGrid(e.clientX, e.clientY);
    this.pointer.active = true;
    this.pointer.down = true;
    this.pointer.x = gx;
    this.pointer.y = gy;
    this.pointer.px = gx;
    this.pointer.py = gy;
    this.disturb(gx, gy, this.settings.wakeRadius * 1.5, this.settings.clickStrength);
  };

  private readonly onPointerUp = (): void => {
    this.pointer.down = false;
  };

  private readonly onPointerLeave = (): void => {
    this.pointer.active = false;
    this.pointer.down = false;
  };

  private toGrid(clientX: number, clientY: number): { gx: number; gy: number } {
    return {
      gx: this.PAD + (clientX / Math.max(1, window.innerWidth)) * this.cols,
      gy: this.PAD + (clientY / Math.max(1, window.innerHeight)) * this.rows,
    };
  }

  private ensureAtlas(): void {
    const isLight = this.isLight;
    const fontPx = this.fontPx;
    if (
      !this.atlasCanvas ||
      this.atlasLight !== isLight ||
      this.atlasDpr !== this.dpr ||
      this.atlasFontPx !== fontPx
    ) {
      this.buildAtlas(isLight, this.dpr, fontPx);
    }
  }

  private buildAtlas(isLight: boolean, dpr: number, fontPx: number): void {
    const tileCssW = Math.max(10, Math.ceil(fontPx * 1.0));
    const tileCssH = Math.max(14, Math.ceil(fontPx * 1.4));
    const tileW = Math.ceil(tileCssW * dpr);
    const tileH = Math.ceil(tileCssH * dpr);

    if (!this.atlasCanvas) {
      this.atlasCanvas = document.createElement('canvas');
    }
    this.atlasCanvas.width = RAMP_LEN * tileW;
    this.atlasCanvas.height = SHADE_LEVELS * tileH;

    const atlasCtx = this.atlasCanvas.getContext('2d');
    if (!atlasCtx) {
      return;
    }

    atlasCtx.clearRect(0, 0, this.atlasCanvas.width, this.atlasCanvas.height);
    atlasCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    atlasCtx.font = `500 ${fontPx}px "Roboto Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    atlasCtx.textAlign = 'center';
    atlasCtx.textBaseline = 'middle';

    const palette = isLight ? LIGHT_PALETTE : DARK_PALETTE;
    const drawCssW = tileW / dpr;
    const drawCssH = tileH / dpr;

    for (let s = 0; s < SHADE_LEVELS; s++) {
      const palIdx = Math.round((s / (SHADE_LEVELS - 1)) * 255);
      atlasCtx.fillStyle = palette[palIdx];
      const cy = (s + 0.5) * drawCssH;
      for (let c = 1; c < RAMP_LEN; c++) {
        const cx = (c + 0.5) * drawCssW;
        atlasCtx.fillText(RAMP[c], cx, cy);
      }
    }

    this.atlasLight = isLight;
    this.atlasDpr = dpr;
    this.atlasFontPx = fontPx;
    this.atlasTileW = tileW;
    this.atlasTileH = tileH;
  }

  private resize(): void {
    if (!this.ctx) return;
    const canvas = this.canvasRef.nativeElement;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = Math.floor(w * this.dpr);
    canvas.height = Math.floor(h * this.dpr);
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ensureAtlas();

    const newCols = Math.max(48, Math.floor(w / this.cellW));
    const newRows = Math.max(28, Math.floor(h / this.cellH));
    if (newCols !== this.cols || newRows !== this.rows) {
      this.cols = newCols;
      this.rows = newRows;
      this.simCols = this.cols + this.PAD * 2;
      this.simRows = this.rows + this.PAD * 2;
      const size = this.simCols * this.simRows;
      this.prev = new Float32Array(size);
      this.curr = new Float32Array(size);
      this.next = new Float32Array(size);
      this.sponge = new Float32Array(size);

      for (let sy = 0; sy < this.simRows; sy++) {
        const dy =
          sy < this.PAD
            ? this.PAD - sy
            : sy >= this.PAD + this.rows
              ? sy - (this.PAD + this.rows - 1)
              : 0;
        const rowOff = sy * this.simCols;
        for (let sx = 0; sx < this.simCols; sx++) {
          const dx =
            sx < this.PAD
              ? this.PAD - sx
              : sx >= this.PAD + this.cols
                ? sx - (this.PAD + this.cols - 1)
                : 0;
          const d = Math.min(this.PAD, Math.hypot(dx, dy)) / this.PAD;
          this.sponge[rowOff + sx] = 1.0 - 0.24 * d * d;
        }
      }
    }
  }

  // Smooth Gaussian ripple impulse
  private disturb(cx: number, cy: number, radius: number, strength: number): void {
    const sigma = radius * 0.45;
    const inv2Sigma2 = 1 / (2 * sigma * sigma);
    const minX = Math.max(1, Math.floor(cx - radius));
    const maxX = Math.min(this.simCols - 2, Math.ceil(cx + radius));
    const minY = Math.max(1, Math.floor(cy - radius));
    const maxY = Math.min(this.simRows - 2, Math.ceil(cy + radius));

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      const rowOff = y * this.simCols;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 < radius * radius) {
          this.curr[rowOff + x] += strength * Math.exp(-d2 * inv2Sigma2);
        }
      }
    }
  }

  private step(): void {
    this.time += 0.005;

    if (this.pointer.active) {
      const dx = this.pointer.x - this.pointer.px;
      const dy = this.pointer.y - this.pointer.py;
      const dist = Math.hypot(dx, dy);

      this.pointer.vx = this.pointer.vx * 0.7 + dx * 0.3;
      this.pointer.vy = this.pointer.vy * 0.7 + dy * 0.3;
      const speed = Math.hypot(this.pointer.vx, this.pointer.vy);

      if (dist > 0.06) {
        const steps = Math.min(20, Math.ceil(dist * 1.2));
        const strength =
          Math.min(0.24, 0.06 + speed * 0.018) * (this.pointer.down ? 1.4 : 1.0);
        const baseRadius = this.settings.wakeRadius;
        const radius = this.pointer.down ? baseRadius * 1.25 : baseRadius;

        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          this.disturb(
            this.pointer.px + dx * t,
            this.pointer.py + dy * t,
            radius,
            strength / Math.sqrt(steps)
          );
        }
      } else if (this.pointer.down) {
        this.disturb(
          this.pointer.x,
          this.pointer.y,
          this.settings.wakeRadius * 1.15,
          Math.sin(this.time * 3.5) * 0.14
        );
      }
      this.pointer.px = this.pointer.x;
      this.pointer.py = this.pointer.y;
    } else {
      this.pointer.vx *= 0.85;
      this.pointer.vy *= 0.85;
    }

    const c2 = this.settings.c2;
    const baseDamping = this.settings.damping;
    const viscosity = this.settings.viscosity;
    const simCols = this.simCols;
    const simRows = this.simRows;
    const curr = this.curr;
    const prev = this.prev;
    const next = this.next;
    const sponge = this.sponge;

    for (let y = 1; y < simRows - 1; y++) {
      const rowOff = y * simCols;
      const upOff = (y - 1) * simCols;
      const dnOff = (y + 1) * simCols;
      for (let x = 1; x < simCols - 1; x++) {
        const i = rowOff + x;
        const lap = curr[i - 1] + curr[i + 1] + curr[upOff + x] + curr[dnOff + x] - 4 * curr[i];
        const prevLap = prev[i - 1] + prev[i + 1] + prev[upOff + x] + prev[dnOff + x] - 4 * prev[i];
        let val =
          (2 * curr[i] - prev[i] + c2 * lap + viscosity * (lap - prevLap)) *
          baseDamping *
          sponge[i];
        if (val > 3.5) val = 3.5;
        else if (val < -3.5) val = -3.5;
        next[i] = val;
      }
    }

    // Mur 1st-order absorbing boundary on outer rim
    const c = Math.sqrt(c2);
    const mur = (c - 1) / (c + 1);
    const bot = (simRows - 1) * simCols;
    const botIn = (simRows - 2) * simCols;
    for (let x = 0; x < simCols; x++) {
      next[x] = curr[simCols + x] + mur * (next[simCols + x] - curr[x]);
      next[bot + x] = curr[botIn + x] + mur * (next[botIn + x] - curr[bot + x]);
    }
    for (let y = 0; y < simRows; y++) {
      const r = y * simCols;
      next[r] = curr[r + 1] + mur * (next[r + 1] - curr[r]);
      const e = r + simCols - 1;
      next[e] = curr[e - 1] + mur * (next[e - 1] - curr[e]);
    }

    this.prev = curr;
    this.curr = next;
    this.next = prev;
  }

  private render(): void {
    const ctx = this.ctx;
    if (!ctx || this.cols === 0 || this.rows === 0) return;

    this.ensureAtlas();
    const atlas = this.atlasCanvas;
    if (!atlas || this.atlasTileW === 0 || this.atlasTileH === 0) return;

    const canvas = this.canvasRef.nativeElement;
    const isLight = this.isLight;

    ctx.fillStyle = isLight ? '#f2f6fc' : '#030812';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const dpr = this.dpr;
    const cols = this.cols;
    const rows = this.rows;
    const invCols = 1 / cols;
    const invRows = 1 / rows;
    const cellPxW = canvas.width / cols;
    const cellPxH = canvas.height / rows;
    const tileW = this.atlasTileW;
    const tileH = this.atlasTileH;
    const halfTileW = tileW * 0.5;
    const halfTileH = tileH * 0.5;
    const curr = this.curr;
    const simCols = this.simCols;
    const pad = this.PAD;
    const timePhase = this.time * 0.7;
    const ambientBreath = this.settings.ambientBreath;

    for (let y = 0; y < rows; y++) {
      const rowOff = (y + pad) * simCols;
      const py = (y + 0.5) * cellPxH - halfTileH;
      const nyPhase = y * invRows * 3.0 - timePhase;

      for (let x = 0; x < cols; x++) {
        const i = rowOff + (x + pad);
        const nx = x * invCols;

        const breath = Math.sin(nx * 6.0 + nyPhase) * ambientBreath;
        const waveH = curr[i];
        const hVal = waveH + breath;

        const hL = curr[i - 1];
        const hR = curr[i + 1];
        const hU = curr[i - simCols];
        const hD = curr[i + simCols];

        const light = (-(hR - hL) * 0.7 - (hD - hU) * 0.7) * 0.48;

        let raw = 0.14 + hVal * 0.4 + Math.abs(waveH) * 0.06 + light * 0.42;
        if (raw < 0) raw = 0;
        else if (raw > 1) raw = 1;
        const shade = Math.pow(raw, 1.38);

        const charIdx = Math.min(RAMP_LEN - 1, Math.floor(shade * RAMP_LEN));
        if (charIdx === 0) continue;

        const shadeIdx = Math.min(SHADE_LEVELS - 1, Math.floor(shade * SHADE_LEVELS));
        const bobY = Math.max(-1.6, Math.min(1.6, -hVal * 1.4)) * dpr;
        const dx = (x + 0.5) * cellPxW - halfTileW;
        const dy = py + bobY;

        ctx.drawImage(
          atlas,
          charIdx * tileW,
          shadeIdx * tileH,
          tileW,
          tileH,
          dx,
          dy,
          tileW,
          tileH
        );
      }
    }
  }
}
