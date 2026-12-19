import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface SiteStats {
  visitors: number;
  pings: number;
}

export interface PingResponse {
  response: string;
}

@Injectable({
  providedIn: 'root',
})
export class SiteStatsService {
  private readonly http = inject(HttpClient);

  getStats(): Observable<SiteStats> {
    return this.http.get<SiteStats>('/api/v1/stats');
  }

  recordVisit(): Observable<SiteStats> {
    return this.http.post<SiteStats>('/api/v1/stats/visit', {});
  }

  sendPing(): Observable<PingResponse> {
    return this.http.get<PingResponse>('/api/v1/ping');
  }
}
