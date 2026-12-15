import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { Error as ResultError, Status } from '../../core/models/result.model';
import { ApiService } from '../../core/services/spotify/api.service';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { ProcessApi } from './api/process.api';
import { TrackProcessing } from './api/track-processing';
import { ProcessComponent } from './process.component';

describe('ProcessComponent', () => {
  let fixture: ComponentFixture<ProcessComponent>;
  let component: ProcessComponent;
  let routerSpy: jasmine.SpyObj<Router>;
  let processApiSpy: jasmine.SpyObj<ProcessApi>;
  let trackProcessingSpy: jasmine.SpyObj<TrackProcessing>;
  let generalUtilsSpy: jasmine.SpyObj<GeneralUtilsService>;

  beforeEach(async () => {
    localStorage.setItem('access_token', 'test-token');

    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate']);
    processApiSpy = jasmine.createSpyObj<ProcessApi>('ProcessApi', [
      'fetchUserProfile',
      'fetchUserTopTracks',
      'fetchUserTopArtists',
      'fetchUserSavedTracks',
    ]);
    trackProcessingSpy = jasmine.createSpyObj<TrackProcessing>('TrackProcessing', [
      'fetchArtistIdsByTrackDetails',
      'fetchArtistDetailsById',
      'condenseGenres',
      'prepareGenreData',
    ]);
    generalUtilsSpy = jasmine.createSpyObj<GeneralUtilsService>('GeneralUtilsService', [
      'loadItemsFromLocalStorage',
      'saveItemsToLocalStorage',
    ]);

    generalUtilsSpy.loadItemsFromLocalStorage.and.returnValue(new ResultError('empty'));
    processApiSpy.fetchUserProfile.and.returnValue(NEVER);
    processApiSpy.fetchUserTopTracks.and.returnValue(NEVER);
    processApiSpy.fetchUserTopArtists.and.returnValue(NEVER);
    processApiSpy.fetchUserSavedTracks.and.returnValue(NEVER);

    await TestBed.configureTestingModule({
      imports: [ProcessComponent],
      providers: [
        { provide: Router, useValue: routerSpy },
        { provide: ApiService, useValue: {} },
        { provide: ProcessApi, useValue: processApiSpy },
        { provide: TrackProcessing, useValue: trackProcessingSpy },
        { provide: GeneralUtilsService, useValue: generalUtilsSpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ProcessComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.removeItem('access_token');
    fixture?.destroy();
  });

  it('should render the glowing overall percentage, subtitle, 5 balanced progress rows, and clean footer', () => {
    const el: HTMLElement = fixture.nativeElement;

    expect(component).toBeTruthy();
    expect(el.querySelector('.metric-hero')?.textContent?.trim()).toMatch(/^\d+%$/);
    expect(el.querySelector('.subtitle')?.textContent?.trim()).toBe('SYNCING SPOTIFY STATS');
    expect(el.querySelector('.disclaimer')?.textContent?.trim()).toBe('Please stay on this page');

    const stepNames = Array.from(el.querySelectorAll('.step-name')).map((node) =>
      node.textContent?.trim()
    );
    expect(stepNames).toEqual([
      'User Profile',
      'Top Tracks',
      'Top Artists',
      'Library Sync',
      'Genre Graph',
    ]);
    expect(el.querySelectorAll('.step-row').length).toBe(5);
  });

  it('should render FAILED status and error track class when a sync step errors', () => {
    processApiSpy.fetchUserSavedTracks.and.returnValue(of(new ResultError('Network error')));

    const errorFixture = TestBed.createComponent(ProcessComponent);
    errorFixture.detectChanges();

    const rows = Array.from(errorFixture.nativeElement.querySelectorAll('.step-row')) as HTMLElement[];
    const libraryRow = rows[3];
    expect(libraryRow.querySelector('.step-percentage')?.textContent?.trim()).toBe('FAILED');
    expect(libraryRow.querySelector('.progress-fill')?.classList.contains('error')).toBeTrue();

    errorFixture.destroy();
  });

  it('should redirect to login when access_token is missing', () => {
    localStorage.removeItem('access_token');
    routerSpy.navigate.calls.reset();

    const unauthFixture = TestBed.createComponent(ProcessComponent);
    unauthFixture.detectChanges();

    expect(routerSpy.navigate).toHaveBeenCalledWith(['/']);
    unauthFixture.destroy();
  });

  it('should reflect loading and success progress classes on the 2px hairline tracks', () => {
    (component as unknown as { updateProgress: (id: string, status: Status, pct: number) => void })
      .updateProgress('profile', Status.SUCCESS, 100);
    fixture.detectChanges();

    const rows = Array.from(fixture.nativeElement.querySelectorAll('.step-row')) as HTMLElement[];
    expect(rows[0].querySelector('.progress-fill')?.classList.contains('success')).toBeTrue();
    expect(rows[1].querySelector('.progress-fill')?.classList.contains('loading')).toBeTrue();
  });
});
