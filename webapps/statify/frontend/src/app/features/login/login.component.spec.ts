import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { AuthService } from '../../core/services/spotify/auth.service';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { ConstellationPreviewComponent } from '../../shared/components/constellation-preview/constellation-preview.component';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let component: LoginComponent;
  let authServiceSpy: jasmine.SpyObj<AuthService>;
  let generalUtilsSpy: jasmine.SpyObj<GeneralUtilsService>;

  beforeEach(async () => {
    authServiceSpy = jasmine.createSpyObj<AuthService>('AuthService', ['redirectToSpotifyLogin']);
    generalUtilsSpy = jasmine.createSpyObj<GeneralUtilsService>('GeneralUtilsService', [
      'removeItemsFromLocalStorage',
    ]);

    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        { provide: AuthService, useValue: authServiceSpy },
        { provide: GeneralUtilsService, useValue: generalUtilsSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture?.destroy();
  });

  it('should render the wordmark, subtitle, ambient constellation preview, and Spotify CTA', () => {
    const el: HTMLElement = fixture.nativeElement;

    expect(component).toBeTruthy();
    expect(el.querySelector('.wordmark')?.textContent?.trim()).toBe('Statify');
    expect(el.querySelector('.subtitle')?.textContent?.trim()).toBe(
      'Your Spotify listening, mapped in 3D.'
    );

    const previewDebug = fixture.debugElement.query(By.directive(ConstellationPreviewComponent));
    expect(previewDebug).not.toBeNull();
    const previewInstance = previewDebug.componentInstance as ConstellationPreviewComponent;
    expect(previewInstance.opacity).toBeCloseTo(0.42, 2);
    expect(previewInstance.scale).toBeCloseTo(1.15, 2);

    const cta: HTMLButtonElement | null = el.querySelector('.login-cta');
    expect(cta).not.toBeNull();
    expect(cta?.textContent).toContain('Continue with Spotify');
    expect(cta?.querySelector('svg')).not.toBeNull();
  });

  it('should clear cached savedTracks and redirect to Spotify OAuth when clicking Continue with Spotify', () => {
    const cta: HTMLButtonElement = fixture.nativeElement.querySelector('.login-cta');
    cta.click();

    expect(generalUtilsSpy.removeItemsFromLocalStorage).toHaveBeenCalledWith('savedTracks');
    expect(authServiceSpy.redirectToSpotifyLogin).toHaveBeenCalledTimes(1);
  });
});
