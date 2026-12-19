import { CommonModule } from '@angular/common';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subject, of, timer } from 'rxjs';
import { catchError, switchMap, tap } from 'rxjs/operators';
import {
  HostTraffic,
  NginxErrorLogEntry,
  ServiceHealth,
  TrafficHealthResponse,
  TrafficHealthService,
  TrafficWindowStats
} from '../../../core/services/traffic-health.service';
import { AppError, parseHttpError } from '../../../core/utils/http-error.util';
import { CardComponent } from '../../../shared/components/card/card.component';

export type TrafficWindow = '15m' | '1h';
export type TrafficViewMode = 'table' | 'cards';
export type ErrorCodeFilter = 'all' | '4xx' | '5xx';

export interface SubdomainRowView {
  host: string;
  upstream: string;
  status: 'UP' | 'DOWN' | 'N/A';
  latencyMs: number | null;
  error: string | null;
  window15m: TrafficWindowStats | null;
  window1h: TrafficWindowStats | null;
}

const EMPTY_WINDOW: TrafficWindowStats = {
  total: 0,
  status2xx: 0,
  status4xx: 0,
  status5xx: 0
};

@Component({
  selector: 'app-traffic-health',
  standalone: true,
  imports: [CommonModule, FormsModule, CardComponent],
  templateUrl: './traffic-health.component.html',
  styleUrl: './traffic-health.component.scss'
})
export class TrafficHealthComponent implements OnInit {
  private readonly trafficHealthService = inject(TrafficHealthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly refreshTrigger$ = new Subject<void>();

  readonly pollIntervalMs = 60_000;

  data: TrafficHealthResponse | null = null;
  isLoading = true;
  fetchError: AppError | null = null;

  selectedWindow: TrafficWindow = '15m';
  viewMode: TrafficViewMode = 'table';
  hostFilter = 'all';
  codeFilter: ErrorCodeFilter = 'all';

  ngOnInit(): void {
    this.refreshTrigger$
      .pipe(
        switchMap(() => timer(0, this.pollIntervalMs)),
        tap(() => {
          this.isLoading = true;
          this.fetchError = null;
        }),
        switchMap(() =>
          this.trafficHealthService.getTrafficHealth().pipe(
            catchError(err => {
              this.fetchError = parseHttpError(err, 'failed to load service health and traffic.');
              this.isLoading = false;
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(response => {
        if (response) {
          this.data = response;
          this.fetchError = null;
          this.isLoading = false;
        }
      });

    this.refreshTrigger$.next();
  }

  refresh(): void {
    this.refreshTrigger$.next();
  }

  setWindow(window: TrafficWindow): void {
    this.selectedWindow = window;
  }

  setViewMode(mode: TrafficViewMode): void {
    this.viewMode = mode;
  }

  setCodeFilter(filter: ErrorCodeFilter): void {
    this.codeFilter = filter;
  }

  toggleHostFilter(host: string): void {
    this.hostFilter = this.hostFilter === host ? 'all' : host;
  }

  get logVolumeAvailable(): boolean {
    return this.data?.logVolumeAvailable ?? false;
  }

  get logSourcePath(): string {
    return this.data?.logSourcePath ?? '/var/log/nginx/access.log';
  }

  get updatedLabel(): string {
    if (this.isLoading && !this.data) {
      return 'PROBING...';
    }
    if (!this.data?.timestamp) {
      return '—';
    }
    return this.formatUtcTime(this.data.timestamp) + ' UTC';
  }

  get subdomainRows(): SubdomainRowView[] {
    if (!this.data) {
      return [];
    }

    const trafficMap = new Map<string, HostTraffic>();
    for (const item of this.data.trafficByHost) {
      trafficMap.set(item.host, item);
    }

    const seen = new Set<string>();
    const rows: SubdomainRowView[] = this.data.services.map((svc: ServiceHealth) => {
      seen.add(svc.host);
      const traffic = trafficMap.get(svc.host);
      return {
        host: svc.host,
        upstream: svc.upstream,
        status: svc.status,
        latencyMs: svc.latencyMs,
        error: svc.error ?? null,
        window15m: this.data!.logVolumeAvailable ? (traffic?.window15m ?? EMPTY_WINDOW) : null,
        window1h: this.data!.logVolumeAvailable ? (traffic?.window1h ?? EMPTY_WINDOW) : null
      };
    });

    for (const traffic of this.data.trafficByHost) {
      if (!seen.has(traffic.host)) {
        rows.push({
          host: traffic.host,
          upstream: 'nginx-routed',
          status: 'N/A',
          latencyMs: null,
          error: null,
          window15m: this.data.logVolumeAvailable ? traffic.window15m : null,
          window1h: this.data.logVolumeAvailable ? traffic.window1h : null
        });
      }
    }

    return rows;
  }

  get availableHosts(): string[] {
    const hosts = new Set<string>();
    for (const row of this.subdomainRows) {
      hosts.add(row.host);
    }
    for (const entry of this.data?.recentErrors ?? []) {
      hosts.add(entry.host);
    }
    return Array.from(hosts);
  }

  get servicesUpCount(): number {
    return this.data?.services.filter(s => s.status === 'UP').length ?? 0;
  }

  get totalServicesCount(): number {
    return this.data?.services.length ?? 0;
  }

  get allServicesUp(): boolean {
    return this.totalServicesCount > 0 && this.servicesUpCount === this.totalServicesCount;
  }

  get avgLatencyMs(): number | null {
    const upServices = this.data?.services.filter(s => s.status === 'UP') ?? [];
    if (upServices.length === 0) {
      return null;
    }
    const sum = upServices.reduce((acc, s) => acc + s.latencyMs, 0);
    return Math.round(sum / upServices.length);
  }

  get totalRequestsInWindow(): number {
    if (!this.data || !this.data.logVolumeAvailable) {
      return 0;
    }
    return this.data.trafficByHost.reduce(
      (acc, h) => acc + this.getWindowStats(h).total,
      0
    );
  }

  get total4xxInWindow(): number {
    if (!this.data || !this.data.logVolumeAvailable) {
      return 0;
    }
    return this.data.trafficByHost.reduce(
      (acc, h) => acc + this.getWindowStats(h).status4xx,
      0
    );
  }

  get total5xxInWindow(): number {
    if (!this.data || !this.data.logVolumeAvailable) {
      return 0;
    }
    return this.data.trafficByHost.reduce(
      (acc, h) => acc + this.getWindowStats(h).status5xx,
      0
    );
  }

  get errorRatePercent(): string {
    const total = this.totalRequestsInWindow;
    if (total === 0) {
      return '0.00%';
    }
    const errors = this.total4xxInWindow + this.total5xxInWindow;
    return `${((errors / total) * 100).toFixed(2)}%`;
  }

  get degradedAlertText(): string | null {
    if (!this.data) {
      return null;
    }
    const downServices = this.data.services.filter(s => s.status === 'DOWN');
    const total5xx = this.total5xxInWindow;

    if (downServices.length === 0 && total5xx === 0) {
      return null;
    }

    const parts: string[] = [];
    if (total5xx > 0) {
      parts.push(`5xx spike detected (${total5xx} errors in ${this.selectedWindow})`);
    }
    if (downServices.length > 0) {
      const names = downServices
        .map(s => `${s.host} (${s.error || 'unreachable'})`)
        .join(', ');
      parts.push(`internal probe DOWN: ${names}`);
    }
    return `[ALERT] ${parts.join(' — ')}`;
  }

  get filteredErrors(): NginxErrorLogEntry[] {
    const entries = this.data?.recentErrors ?? [];
    return entries.filter(entry => {
      if (this.hostFilter !== 'all' && entry.host !== this.hostFilter) {
        return false;
      }
      if (this.codeFilter === '4xx' && (entry.status < 400 || entry.status >= 500)) {
        return false;
      }
      if (this.codeFilter === '5xx' && entry.status < 500) {
        return false;
      }
      return true;
    });
  }

  get totalErrorEntriesCount(): number {
    return this.data?.recentErrors.length ?? 0;
  }

  getRowActiveWindow(row: SubdomainRowView): TrafficWindowStats | null {
    return this.selectedWindow === '15m' ? row.window15m : row.window1h;
  }

  isRowDegraded(row: SubdomainRowView): boolean {
    const stats = this.getRowActiveWindow(row);
    return row.status === 'DOWN' || (stats !== null && stats.status5xx > 0);
  }

  formatUtcTime(isoTimestamp: string): string {
    const parsed = new Date(isoTimestamp);
    if (Number.isNaN(parsed.getTime())) {
      return isoTimestamp;
    }
    const hh = String(parsed.getUTCHours()).padStart(2, '0');
    const mm = String(parsed.getUTCMinutes()).padStart(2, '0');
    const ss = String(parsed.getUTCSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  private getWindowStats(hostTraffic: HostTraffic): TrafficWindowStats {
    return this.selectedWindow === '15m' ? hostTraffic.window15m : hostTraffic.window1h;
  }
}
