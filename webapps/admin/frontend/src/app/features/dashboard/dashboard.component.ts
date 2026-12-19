import { Component } from '@angular/core';
import { CardComponent } from '../../shared/components/card/card.component';
import { ContainerStatusComponent } from './container-status/container-status.component';
import { PiTelemetryComponent } from './pi-telemetry/pi-telemetry.component';
import { TrafficHealthComponent } from './traffic-health/traffic-health.component';

export type DashboardTab = 'host' | 'containers' | 'traffic' | 'all';

export interface DashboardTabItem {
  id: DashboardTab;
  label: string;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CardComponent,
    PiTelemetryComponent,
    ContainerStatusComponent,
    TrafficHealthComponent
  ],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.scss'
})
export class DashboardComponent {
  readonly tabs: DashboardTabItem[] = [
    { id: 'host', label: 'pi host' },
    { id: 'containers', label: 'containers' },
    { id: 'traffic', label: 'traffic & health' },
    { id: 'all', label: 'all' }
  ];

  activeTab: DashboardTab = 'host';

  selectTab(tab: DashboardTab): void {
    this.activeTab = tab;
  }
}
