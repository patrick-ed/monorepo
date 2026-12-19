import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { TokenService } from './token.service';

export interface TrafficWindowStats {
  total: number;
  status2xx: number;
  status4xx: number;
  status5xx: number;
}

export interface HostTraffic {
  host: string;
  window15m: TrafficWindowStats;
  window1h: TrafficWindowStats;
}

export interface ServiceHealth {
  host: string;
  upstream: string;
  probeUrl: string;
  status: 'UP' | 'DOWN';
  httpStatus: number | null;
  latencyMs: number;
  error?: string | null;
}

export interface NginxErrorLogEntry {
  timestamp: string;
  status: number;
  host: string;
  method: string;
  path: string;
  upstream: string;
  requestTimeMs: number;
}

export interface TrafficHealthResponse {
  timestamp: string;
  logVolumeAvailable: boolean;
  logSourcePath: string;
  services: ServiceHealth[];
  trafficByHost: HostTraffic[];
  recentErrors: NginxErrorLogEntry[];
}

@Injectable({
  providedIn: 'root'
})
export class TrafficHealthService {
  private readonly http = inject(HttpClient);
  private readonly tokenService = inject(TokenService);
  private readonly endpoint = '/api/v1/monitoring/traffic-health';

  getTrafficHealth(): Observable<TrafficHealthResponse> {
    const token = this.tokenService.getToken();
    const headers = token
      ? new HttpHeaders({ Authorization: `Bearer ${token}` })
      : undefined;

    return this.http.get<TrafficHealthResponse>(
      this.endpoint,
      headers ? { headers } : {}
    );
  }
}
