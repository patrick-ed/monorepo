import { isPlatformBrowser, NgIf } from '@angular/common';
import { Component, HostListener, Inject, PLATFORM_ID, Renderer2 } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Theme } from './core/enums/theme.enum';
import { ButtonComponent } from './core/components/button/button.component';
import {
  AsciiWavesComponent,
  DEFAULT_WAVE_SETTINGS,
  WaveSettings,
} from './core/components/ascii-waves/ascii-waves.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, NgIf, ButtonComponent, AsciiWavesComponent],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss']
})
export class AppComponent {
  theme: Theme = Theme.Dark;
  Theme = Theme;
  THEME_KEY = 'theme';

  settingsOpen = false;
  fps: number | null = null;
  waveSettings: WaveSettings = { ...DEFAULT_WAVE_SETTINGS };

  constructor(
    private renderer: Renderer2,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    if (isPlatformBrowser(this.platformId)) {
      const storedTheme = localStorage.getItem(this.THEME_KEY);
      if (storedTheme) {
        this.theme = storedTheme as Theme;
      }
      this.updateThemeAttribute();
    }
  }

  toggleTheme() {
    this.theme = this.theme === Theme.Dark ? Theme.Light : Theme.Dark;
    if (isPlatformBrowser(this.platformId)) {
      localStorage.setItem(this.THEME_KEY, this.theme);
    }
    this.updateThemeAttribute();
  }

  toggleSettings() {
    this.settingsOpen = !this.settingsOpen;
  }

  updateSetting<K extends keyof WaveSettings>(key: K, event: Event) {
    const value = Number((event.target as HTMLInputElement).value);
    this.waveSettings = {
      ...this.waveSettings,
      [key]: value,
    };
  }

  resetSettings() {
    this.waveSettings = { ...DEFAULT_WAVE_SETTINGS };
  }

  onFpsChange(fps: number) {
    this.fps = fps;
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.settingsOpen) {
      this.settingsOpen = false;
    }
  }

  private updateThemeAttribute() {
    if (isPlatformBrowser(this.platformId)) {
      if (this.theme === Theme.Dark) {
        this.renderer.setAttribute(document.documentElement, 'data-theme', 'dark');
      } else {
        this.renderer.removeAttribute(document.documentElement, 'data-theme');
      }
    }
  }
}
