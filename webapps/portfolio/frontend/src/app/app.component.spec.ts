import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';
import { DEFAULT_WAVE_SETTINGS } from './core/components/ascii-waves/ascii-waves.component';
import { Theme } from './core/enums/theme.enum';

describe('AppComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('should create the app with dark theme by default', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
    expect(app.theme).toBe(Theme.Dark);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('should toggle theme, persist to localStorage, and update data-theme attribute', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    app.toggleTheme();
    expect(app.theme).toBe(Theme.Light);
    expect(localStorage.getItem('theme')).toBe(Theme.Light);
    expect(document.documentElement.hasAttribute('data-theme')).toBeFalse();

    app.toggleTheme();
    expect(app.theme).toBe(Theme.Dark);
    expect(localStorage.getItem('theme')).toBe(Theme.Dark);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });

  it('should toggle settings panel and close it on Escape', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    fixture.detectChanges();

    expect(app.settingsOpen).toBeFalse();
    app.toggleSettings();
    fixture.detectChanges();
    expect(app.settingsOpen).toBeTrue();
    expect(fixture.nativeElement.querySelector('.settings-panel')).toBeTruthy();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(app.settingsOpen).toBeFalse();
    expect(fixture.nativeElement.querySelector('.settings-panel')).toBeNull();
  });

  it('should update and reset wave settings', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;

    app.updateSetting('c2', { target: { value: '0.15' } } as unknown as Event);
    expect(app.waveSettings.c2).toBe(0.15);

    app.resetSettings();
    expect(app.waveSettings).toEqual(DEFAULT_WAVE_SETTINGS);
  });
});
