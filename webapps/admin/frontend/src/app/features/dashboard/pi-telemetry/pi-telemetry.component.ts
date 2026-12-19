import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Subject, Subscription, interval, takeUntil } from 'rxjs';
import { SystemTelemetry, TelemetryService } from '../../../core/services/telemetry.service';
import { AppError, parseHttpError } from '../../../core/utils/http-error.util';
import { CardComponent } from '../../../shared/components/card/card.component';

export type MetricSeverity = 'ok' | 'warn' | 'crit' | 'loading' | 'unavailable';

export interface MetricMeta {
  severity: MetricSeverity;
  label: string;
  cardClass: string;
}

export interface TelemetryAlert {
  severity: 'error' | 'warning';
  message: string;
  retryable: boolean;
}

const BYTES_PER_GIB = 1024 * 1024 * 1024;
const POLL_INTERVAL_MS = 15_000;

@Component({
  selector: 'app-pi-telemetry',
  standalone: true,
  imports: [CommonModule, CardComponent],
  templateUrl: './pi-telemetry.component.html',
  styleUrl: './pi-telemetry.component.scss',
})
export class PiTelemetryComponent implements OnInit, OnDestroy {
  private readonly telemetryService = inject(TelemetryService);
  private readonly destroy$ = new Subject<void>();
  private pollSub: Subscription | null = null;
  private activeRequestSub: Subscription | null = null;

  telemetry: SystemTelemetry | null = null;
  isLoading = true;
  isRefreshing = false;
  autoPollEnabled = true;
  apiError: AppError | null = null;
  alertDismissed = false;

  ngOnInit(): void {
    this.fetchTelemetry(false);
    this.startPolling();
  }

  ngOnDestroy(): void {
    this.stopPolling();
    this.activeRequestSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
  }

  refresh(): void {
    this.alertDismissed = false;
    this.fetchTelemetry(true);
  }

  toggleAutoPoll(): void {
    this.autoPollEnabled = !this.autoPollEnabled;
    if (this.autoPollEnabled) {
      this.startPolling();
    } else {
      this.stopPolling();
    }
  }

  dismissAlert(): void {
    this.alertDismissed = true;
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollSub = interval(POLL_INTERVAL_MS)
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        if (!this.isRefreshing) {
          this.fetchTelemetry(true);
        }
      });
  }

  private stopPolling(): void {
    this.pollSub?.unsubscribe();
    this.pollSub = null;
  }

  private fetchTelemetry(isBackgroundOrManual: boolean): void {
    this.activeRequestSub?.unsubscribe();

    if (!this.telemetry && !isBackgroundOrManual) {
      this.isLoading = true;
    }
    this.isRefreshing = true;

    this.activeRequestSub = this.telemetryService
      .getTelemetry()
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          this.telemetry = data;
          this.apiError = null;
          this.isLoading = false;
          this.isRefreshing = false;
        },
        error: (err) => {
          this.apiError = parseHttpError(err, 'failed to fetch host telemetry.');
          this.isLoading = false;
          this.isRefreshing = false;
          this.alertDismissed = false;
        },
      });
  }

  get overallBadge(): { text: string; severity: MetricSeverity } {
    if (this.isLoading && !this.telemetry) {
      return { text: '[LOADING...]', severity: 'loading' };
    }
    if (this.apiError && !this.telemetry) {
      return { text: '[ERR · OFFLINE]', severity: 'crit' };
    }
    if (this.apiError) {
      return { text: '[ERR · STALE]', severity: 'crit' };
    }
    const temp = this.telemetry?.cpuTempCelsius;
    if (temp !== null && temp !== undefined && temp >= 80) {
      return { text: '[CRIT · THERMAL]', severity: 'crit' };
    }
    const diskPct = this.telemetry?.disk?.usedPercent;
    if (diskPct !== undefined && diskPct >= 90) {
      return { text: '[CRIT · DISK]', severity: 'crit' };
    }
    const loadMeta = this.loadMeta;
    if (loadMeta.severity === 'crit') {
      return { text: '[CRIT · LOAD]', severity: 'crit' };
    }
    const ramMeta = this.ramMeta;
    if (ramMeta.severity === 'crit') {
      return { text: '[CRIT · MEMORY]', severity: 'crit' };
    }
    if (
      this.tempMeta.severity === 'warn' ||
      loadMeta.severity === 'warn' ||
      ramMeta.severity === 'warn' ||
      this.diskMeta.severity === 'warn'
    ) {
      return { text: '[WARN]', severity: 'warn' };
    }
    return { text: '[OK]', severity: 'ok' };
  }

  get activeAlert(): TelemetryAlert | null {
    if (this.apiError) {
      return {
        severity: this.apiError.severity,
        message: `API ERROR: ${this.apiError.message}`,
        retryable: true,
      };
    }
    if (this.alertDismissed || !this.telemetry) {
      return null;
    }

    const temp = this.telemetry.cpuTempCelsius;
    const load1m = this.telemetry.loadAverage?.oneMinute;
    if (temp !== null && temp !== undefined && temp >= 80) {
      const loadSuffix =
        load1m !== undefined
          ? ` with 1m load ${load1m.toFixed(2)} across ${this.telemetry.cpuCores} cores.`
          : '.';
      return {
        severity: 'error',
        message: `THERMAL ALERT: CPU temperature reached ${temp.toFixed(1)} °C (≥80 °C throttle threshold)${loadSuffix}`,
        retryable: false,
      };
    }

    const disk = this.telemetry.disk;
    if (disk && disk.usedPercent >= 90) {
      return {
        severity: 'warning',
        message: `LOW DISK SPACE: Disk (${disk.path}) is at ${disk.usedPercent.toFixed(1)}% capacity (${this.formatGiB(disk.freeBytes, 1)} GiB free). Docker images or logs may need pruning.`,
        retryable: false,
      };
    }

    return null;
  }

  get tempMeta(): MetricMeta {
    if (this.isLoading && !this.telemetry) {
      return { severity: 'loading', label: 'LOADING', cardClass: '' };
    }
    if (this.apiError && !this.telemetry) {
      return { severity: 'unavailable', label: 'UNAVAILABLE', cardClass: 'card-muted' };
    }
    const temp = this.telemetry?.cpuTempCelsius;
    if (temp === null || temp === undefined) {
      return { severity: 'unavailable', label: 'UNAVAILABLE', cardClass: 'card-muted' };
    }
    if (temp >= 80) {
      return { severity: 'crit', label: 'CRITICAL', cardClass: 'card-crit' };
    }
    if (temp >= 65) {
      return { severity: 'warn', label: 'WARM', cardClass: 'card-warn' };
    }
    return { severity: 'ok', label: 'NORMAL', cardClass: '' };
  }

  get loadMeta(): MetricMeta {
    if (this.isLoading && !this.telemetry) {
      return { severity: 'loading', label: 'LOADING', cardClass: '' };
    }
    if (!this.telemetry?.loadAverage) {
      return { severity: 'unavailable', label: 'UNAVAILABLE', cardClass: 'card-muted' };
    }
    return this.evaluateLoad(this.telemetry.loadAverage.oneMinute, this.telemetry.cpuCores);
  }

  get ramMeta(): MetricMeta {
    if (this.isLoading && !this.telemetry) {
      return { severity: 'loading', label: 'LOADING', cardClass: '' };
    }
    if (!this.telemetry?.memory) {
      return { severity: 'unavailable', label: 'UNAVAILABLE', cardClass: 'card-muted' };
    }
    const meta = this.evaluatePercent(this.telemetry.memory.usedPercent, 80, 92);
    return {
      ...meta,
      label: meta.label === 'OK' ? 'HEALTHY' : meta.label,
    };
  }

  get swapMeta(): MetricMeta {
    if (this.isLoading && !this.telemetry) {
      return { severity: 'loading', label: 'LOADING', cardClass: '' };
    }
    if (!this.telemetry?.memory) {
      return { severity: 'unavailable', label: 'UNAVAILABLE', cardClass: 'card-muted' };
    }
    return this.evaluatePercent(this.telemetry.memory.swapUsedPercent, 50, 80);
  }

  get diskMeta(): MetricMeta {
    if (this.isLoading && !this.telemetry) {
      return { severity: 'loading', label: 'LOADING', cardClass: '' };
    }
    if (!this.telemetry?.disk) {
      return { severity: 'unavailable', label: 'UNAVAILABLE', cardClass: 'card-muted' };
    }
    return this.evaluatePercent(this.telemetry.disk.usedPercent, 80, 90);
  }

  get lastUpdatedText(): string {
    if (this.isLoading && !this.telemetry) {
      return 'Updated: fetching...';
    }
    if (this.apiError && !this.telemetry) {
      return 'Updated: failed';
    }
    const collected = this.telemetry?.collectedAt;
    if (!collected) {
      return 'Updated: --';
    }
    const timePart = collected.length >= 19 ? collected.slice(11, 19) : collected;
    return `Updated: ${timePart} UTC`;
  }

  get loadUtilPercent(): string {
    if (!this.telemetry?.loadAverage || this.telemetry.cpuCores <= 0) {
      return '--%';
    }
    const pct = Math.min(100, (this.telemetry.loadAverage.oneMinute / this.telemetry.cpuCores) * 100);
    return `~${pct.toFixed(1)}%`;
  }

  evaluateLoad(loadValue: number, cores: number): MetricMeta {
    const safeCores = Math.max(1, cores);
    const ratio = loadValue / safeCores;
    if (ratio >= 0.9) {
      return { severity: 'crit', label: 'SATURATED', cardClass: 'card-crit' };
    }
    if (ratio >= 0.65) {
      return { severity: 'warn', label: 'HIGH', cardClass: 'card-warn' };
    }
    return { severity: 'ok', label: 'NOMINAL', cardClass: '' };
  }

  evaluatePercent(pct: number, warnAt: number, critAt: number): MetricMeta {
    if (pct >= critAt) {
      return { severity: 'crit', label: 'CRITICAL', cardClass: 'card-crit' };
    }
    if (pct >= warnAt) {
      return { severity: 'warn', label: 'ELEVATED', cardClass: 'card-warn' };
    }
    return { severity: 'ok', label: 'OK', cardClass: '' };
  }

  buildAsciiBar(pct: number | null | undefined, width = 20): string {
    if (this.isLoading && !this.telemetry) {
      return `[${'░'.repeat(width)}]   --%`;
    }
    if (pct === null || pct === undefined || Number.isNaN(pct)) {
      return `[${'-'.repeat(width)}]   N/A`;
    }
    const clamped = Math.max(0, Math.min(100, pct));
    const filled = Math.round((clamped / 100) * width);
    const empty = width - filled;
    const pctStr = clamped.toFixed(1).padStart(5, ' ');
    return `[${'█'.repeat(filled)}${'░'.repeat(empty)}] ${pctStr}%`;
  }

  formatGiB(bytes: number | null | undefined, decimals = 2): string {
    if (bytes === null || bytes === undefined) {
      return '--';
    }
    return (bytes / BYTES_PER_GIB).toFixed(decimals);
  }
}
