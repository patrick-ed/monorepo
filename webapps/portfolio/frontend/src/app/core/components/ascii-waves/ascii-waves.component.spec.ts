import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AsciiWavesComponent } from './ascii-waves.component';

describe('AsciiWavesComponent', () => {
  let component: AsciiWavesComponent;
  let fixture: ComponentFixture<AsciiWavesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AsciiWavesComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(AsciiWavesComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
