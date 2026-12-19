import { Component } from '@angular/core';
import { CardComponent } from '../../shared/components/card/card.component';
import { ContainerStatusComponent } from './container-status/container-status.component';
import { PiTelemetryComponent } from './pi-telemetry/pi-telemetry.component';
import { TrafficHealthComponent } from './traffic-health/traffic-health.component';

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
export class DashboardComponent {}
