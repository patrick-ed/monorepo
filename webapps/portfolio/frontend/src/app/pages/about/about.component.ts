import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Component, Inject, OnDestroy, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { CardComponent } from '../../core/components/card/card.component';
import { SiteStats, SiteStatsService } from '../../core/services/site-stats.service';

interface SocialLink {
  name: string,
  link: string,
}

const VISIT_SESSION_KEY = 'portfolio_visited';
const PING_COOLDOWN_MS = 1400;

@Component({
  selector: 'app-about',
  imports: [
    CardComponent,
    CommonModule
  ],
  templateUrl: './about.component.html',
  styleUrl: './about.component.scss'
})
export class AboutComponent implements OnInit, OnDestroy {
  private readonly siteStatsService = inject(SiteStatsService);
  private readonly birthDate = new Date('2006-04-25');
  private readonly joinYear = 2024;
  private readonly joinMonth = 8; // September (0-indexed)

  private statsSub: Subscription | null = null;
  private pingSub: Subscription | null = null;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;

  statsLoaded = false;
  visitors = 0;
  pings = 0;
  pingCooldown = false;

  constructor(@Inject(PLATFORM_ID) private readonly platformId: Object) {}

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    const alreadyVisited = this.hasRecordedVisit();
    const request$ = alreadyVisited
      ? this.siteStatsService.getStats()
      : this.siteStatsService.recordVisit();

    this.statsSub = request$.subscribe({
      next: (stats: SiteStats) => {
        this.visitors = stats.visitors;
        this.pings = stats.pings;
        this.statsLoaded = true;
        if (!alreadyVisited) {
          this.markVisitRecorded();
        }
      },
      error: () => {
        // Fail quietly if backend telemetry is unreachable
      },
    });
  }

  ngOnDestroy(): void {
    this.statsSub?.unsubscribe();
    this.pingSub?.unsubscribe();
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }
  }

  sendPing(): void {
    if (this.pingCooldown) {
      return;
    }

    this.pingCooldown = true;
    this.pingSub?.unsubscribe();
    this.pingSub = this.siteStatsService.sendPing().subscribe({
      next: () => {
        this.pings += 1;
        this.schedulePingReset();
      },
      error: () => {
        this.pingCooldown = false;
      },
    });
  }

  private schedulePingReset(): void {
    if (this.pingTimer !== null) {
      clearTimeout(this.pingTimer);
    }
    this.pingTimer = setTimeout(() => {
      this.pingCooldown = false;
      this.pingTimer = null;
    }, PING_COOLDOWN_MS);
  }

  private hasRecordedVisit(): boolean {
    try {
      return sessionStorage.getItem(VISIT_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  }

  private markVisitRecorded(): void {
    try {
      sessionStorage.setItem(VISIT_SESSION_KEY, '1');
    } catch {
      // Ignore storage quota/privacy restrictions
    }
  }

  get age(): number {
    const today = new Date();
    let age = today.getFullYear() - this.birthDate.getFullYear();
    const m = today.getMonth() - this.birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < this.birthDate.getDate())) {
      age--;
    }
    return age;
  }

  get experienceDuration(): string {
    const today = new Date();
    const totalMonths =
      (today.getFullYear() - this.joinYear) * 12 +
      (today.getMonth() - this.joinMonth);
    const years = Math.floor(totalMonths / 12);

    if (years < 1) {
      return 'Less than a year';
    }
    if (years === 1) {
      return 'More than one year';
    }
    return `More than ${this.numberToWords(years)} years`;
  }

  private numberToWords(n: number): string {
    const ones = [
      'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
      'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
      'seventeen', 'eighteen', 'nineteen',
    ];
    const tens = [
      '', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety',
    ];

    if (n < 20) {
      return ones[n];
    }
    if (n < 100) {
      const ten = tens[Math.floor(n / 10)];
      const remainder = n % 10;
      return remainder === 0 ? ten : `${ten}-${ones[remainder]}`;
    }
    return String(n);
  }

  linkedin: SocialLink = {name: 'Linkedin', link: 'https://www.linkedin.com/in/patricked/'};
  github: SocialLink = {name: 'Github', link: 'https://github.com/patrick-ed/'};
  leetcode: SocialLink = {name: 'Leetcode', link: 'https://leetcode.com/u/patrick-ed/'};
  email: SocialLink = {name: 'Email', link: 'mailto:patrickedumdum@gmail.com'};

  resume: SocialLink = {name: 'Resume', link: 'mailto:patrickedumdum@gmail.com?subject=pls can i have resume&body=this is a request for ur resume'};

  socialLinks: SocialLink[] = [this.linkedin, this.github, this.leetcode, this.email, this.resume];

}
