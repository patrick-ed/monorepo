import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface LoadAverage {
  oneMinute: number;
  fiveMinutes: number;
  fifteenMinutes: number;
}

export interface MemoryTelemetry {
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
  swapTotalBytes: number;
  swapFreeBytes: number;
  swapUsedBytes: number;
  swapUsedPercent: number;
}

export interface DiskTelemetry {
  path: string;
  totalBytes: number;
  freeBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface SystemTelemetry {
  collectedAt: string;
  hostname: string;
  kernelVersion: string;
  cpuCores: number;
  cpuTempCelsius: number | null;
  loadAverage: LoadAverage | null;
  memory: MemoryTelemetry | null;
  disk: DiskTelemetry | null;
  uptimeSeconds: number | null;
  uptimeFormatted: string | null;
}

@Injectable({
  providedIn: 'root',
})
export class TelemetryService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = '/api/v1/system/telemetry';

  getTelemetry(): Observable<SystemTelemetry> {
    return this.http.get<SystemTelemetry>(this.endpoint);
  }
}
