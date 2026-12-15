import { Component, inject } from '@angular/core';
import { AuthService } from '../../core/services/spotify/auth.service';
import { GeneralUtilsService } from '../../core/services/utils/general-utils.service';
import { ConstellationPreviewComponent } from '../../shared/components/constellation-preview/constellation-preview.component';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [ConstellationPreviewComponent],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent {
  private spotifyAuthService = inject(AuthService);
  private generalUtils = inject(GeneralUtilsService);

  login(): void {
    this.generalUtils.removeItemsFromLocalStorage('savedTracks');
    this.spotifyAuthService.redirectToSpotifyLogin();
  }
}
