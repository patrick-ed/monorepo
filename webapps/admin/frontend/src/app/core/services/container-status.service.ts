import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { TokenService } from './token.service';

export type ContainerState = 'RUNNING' | 'RESTARTING' | 'EXITED' | 'PAUSED' | 'CREATED' | 'DEAD' | string;

export interface ContainerStatus {
  id: string;
  name: string;
  stack: string;
  image: string;
  state: ContainerState;
  status: string;
  uptime: string;
  restarts: number;
  cpuPercent: number;
  memMb: number;
  memLimitMb: number;
  startedAt?: string | null;
}

export interface ContainerSummary {
  total: number;
  running: number;
  restarting: number;
  exited: number;
  totalCpuPercent: number;
  totalMemMb: number;
}

export interface ContainerStatusResponse {
  fetchedAt: string;
  containers: ContainerStatus[];
  summary: ContainerSummary;
}

@Injectable({
  providedIn: 'root'
})
export class ContainerStatusService {
  private readonly http = inject(HttpClient);
  private readonly tokenService = inject(TokenService);
  private readonly endpoint = '/api/v1/containers';

  getContainers(forceRefresh = false): Observable<ContainerStatusResponse> {
    const token = this.tokenService.getToken();
    const headers = token ? new HttpHeaders({ Authorization: `Bearer ${token}` }) : undefined;
    const params = forceRefresh ? new HttpParams().set('refresh', 'true') : undefined;

    return this.http.get<ContainerStatusResponse>(this.endpoint, {
      headers,
      params
    });
  }
}
