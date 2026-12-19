import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, of, switchMap, timer } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import {
  ContainerStatus,
  ContainerStatusResponse,
  ContainerStatusService,
  ContainerSummary
} from '../../../core/services/container-status.service';
import { AppError, parseHttpError } from '../../../core/utils/http-error.util';
import { CardComponent } from '../../../shared/components/card/card.component';

export interface StackGroup {
  stack: string;
  containers: ContainerStatus[];
  runningCount: number;
  allRunning: boolean;
}

const PREFERRED_STACK_ORDER = ['portfolio', 'statify', 'admin', 'nginx'];

@Component({
  selector: 'app-container-status',
  standalone: true,
  imports: [CommonModule, CardComponent],
  templateUrl: './container-status.component.html',
  styleUrl: './container-status.component.scss'
})
export class ContainerStatusComponent implements OnInit {
  private readonly containerStatusService = inject(ContainerStatusService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly refreshTrigger$ = new Subject<boolean>();

  readonly pollIntervalMs = 30000;

  containers: ContainerStatus[] = [];
  selectedStack = 'all';
  loading = true;
  refreshing = false;
  error: AppError | null = null;
  errorDetail: string | null = null;
  lastSyncedAt: Date | null = null;

  ngOnInit(): void {
    this.refreshTrigger$
      .pipe(
        switchMap((forceRefresh) =>
          timer(0, this.pollIntervalMs).pipe(
            switchMap((tick) => {
              const isManual = forceRefresh && tick === 0;
              if (this.containers.length === 0 && !this.error) {
                this.loading = true;
              } else {
                this.refreshing = true;
              }
              return this.containerStatusService.getContainers(isManual).pipe(
                tap((response: ContainerStatusResponse) => {
                  this.containers = response.containers ?? [];
                  this.lastSyncedAt = response.fetchedAt ? new Date(response.fetchedAt) : new Date();
                  this.error = null;
                  this.errorDetail = null;
                  this.loading = false;
                  this.refreshing = false;
                }),
                catchError((err: unknown) => {
                  this.error = parseHttpError(err, 'failed to load container status.');
                  this.errorDetail = this.extractProxyDetail(err);
                  this.loading = false;
                  this.refreshing = false;
                  return of(null);
                })
              );
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();

    this.refreshTrigger$.next(false);
  }

  manualRefresh(): void {
    this.refreshTrigger$.next(true);
  }

  selectStack(stack: string): void {
    this.selectedStack = stack;
  }

  get availableStacks(): string[] {
    const present = new Set(this.containers.map((c) => c.stack));
    const ordered: string[] = [];
    for (const s of PREFERRED_STACK_ORDER) {
      if (present.has(s)) {
        ordered.push(s);
        present.delete(s);
      }
    }
    const extras = Array.from(present).sort();
    return ['all', ...ordered, ...extras];
  }

  get filteredContainers(): ContainerStatus[] {
    if (this.selectedStack === 'all') {
      return this.containers;
    }
    return this.containers.filter((c) => c.stack === this.selectedStack);
  }

  get stackGroups(): StackGroup[] {
    const grouped = new Map<string, ContainerStatus[]>();
    for (const container of this.filteredContainers) {
      const list = grouped.get(container.stack) ?? [];
      list.push(container);
      grouped.set(container.stack, list);
    }

    const keys = Array.from(grouped.keys()).sort((a, b) => {
      const idxA = PREFERRED_STACK_ORDER.indexOf(a);
      const idxB = PREFERRED_STACK_ORDER.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });

    return keys.map((stack) => {
      const list = grouped.get(stack) ?? [];
      const runningCount = list.filter((c) => c.state === 'RUNNING').length;
      return {
        stack,
        containers: list,
        runningCount,
        allRunning: list.length > 0 && runningCount === list.length
      };
    });
  }

  get summary(): ContainerSummary {
    const items = this.filteredContainers;
    return {
      total: items.length,
      running: items.filter((c) => c.state === 'RUNNING').length,
      restarting: items.filter((c) => c.state === 'RESTARTING').length,
      exited: items.filter((c) => c.state === 'EXITED').length,
      totalCpuPercent: Math.round(items.reduce((acc, c) => acc + c.cpuPercent, 0) * 10) / 10,
      totalMemMb: items.reduce((acc, c) => acc + c.memMb, 0)
    };
  }

  get degradedContainers(): ContainerStatus[] {
    return this.containers.filter((c) => c.state !== 'RUNNING');
  }

  formatShortImage(image: string): string {
    return image.replace('ghcr.io/patrick-ed/monorepo/', 'ghcr.io/.../');
  }

  getMemoryPercent(container: ContainerStatus): number {
    if (!container.memLimitMb || container.memLimitMb <= 0) {
      return 0;
    }
    return Math.min(100, Math.max(0, Math.round((container.memMb / container.memLimitMb) * 100)));
  }

  getClampedPercent(value: number): number {
    return Math.min(100, Math.max(0, value));
  }

  getBarLevel(percent: number): string {
    if (percent >= 80) return 'crit';
    if (percent >= 45) return 'warn';
    return '';
  }

  getStateClass(state: string): string {
    if (state === 'RUNNING') return 'status-running';
    if (state === 'RESTARTING') return 'status-restarting';
    return 'status-exited';
  }

  getRowClass(state: string): string {
    if (state === 'EXITED' || state === 'DEAD') return 'row-unhealthy';
    if (state === 'RESTARTING') return 'row-restarting';
    return '';
  }

  private extractProxyDetail(err: unknown): string | null {
    if (err instanceof HttpErrorResponse && err.error && typeof err.error === 'object') {
      const msg = (err.error as Record<string, unknown>)['error'];
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim();
      }
    }
    return null;
  }
}
