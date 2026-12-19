import { Component, inject, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { AuthComponent, AuthCredentials } from '../auth/auth.component';
import { AuthService } from '../auth/auth.service';
import { OtpComponent, OtpCredentials } from "../otp/otp.component";
import { OtpService } from '../otp/otp.service';
import { CardComponent } from '../../shared/components/card/card.component';
import { SiteMonitoringService, SiteStatus } from "../../core/services/site-monitoring.service";
import { AppError, parseHttpError } from '../../core/utils/http-error.util';
import { Observable } from "rxjs";
import { CommonModule } from "@angular/common";

@Component({
    selector: 'app-home',
    imports: [CommonModule, AuthComponent, OtpComponent, CardComponent],
    templateUrl: './home.component.html',
    styleUrl: './home.component.scss',
    standalone: true,
})
export class HomeComponent implements OnInit {

  private authService = inject(AuthService);
  private otpService = inject(OtpService);
  private router = inject(Router);
  private siteMonitoringService = inject(SiteMonitoringService);

  loggedIn = false;
  verifiedOtp = false;
  username = '';

  isSubmitting = false;
  loginError: string | null = null;
  otpError: string | null = null;
  systemError: AppError | null = null;

  siteStatuses$!: Observable<SiteStatus[]>;

  ngOnInit(): void {
    this.siteStatuses$ = this.siteMonitoringService.getSiteStatuses();
  }

  clearLoginError(): void {
    this.loginError = null;
  }

  clearOtpError(): void {
    this.otpError = null;
  }

  clearSystemError(): void {
    this.systemError = null;
  }

  handleBackToLogin(): void {
    this.loggedIn = false;
    this.verifiedOtp = false;
    this.otpError = null;
    this.systemError = null;
  }

  handleLogin(credentials: AuthCredentials) {
    this.loginError = null;
    this.systemError = null;
    this.isSubmitting = true;

    this.authService.login(credentials).subscribe({
      next: () => {
        this.isSubmitting = false;
        this.loggedIn = true;
        this.verifiedOtp = false;
        this.username = credentials.username || '';
      },
      error: (error) => {
        console.error('Login failed:', error);
        this.isSubmitting = false;
        this.loggedIn = false;
        this.verifiedOtp = false;

        const parsed = parseHttpError(error, 'Invalid username or password');
        if (parsed.kind === 'system') {
          this.systemError = parsed;
        } else {
          this.loginError = parsed.message;
        }
      }
    });
  }

  handleOtp(otpCredentials: OtpCredentials) {
    this.otpError = null;
    this.systemError = null;
    this.isSubmitting = true;
    otpCredentials.username = this.username;

    this.otpService.verifyOtp(otpCredentials).subscribe({
      next: (response) => {
        this.isSubmitting = false;
        try {
          const parsedResponse = JSON.parse(response);
          const token = parsedResponse?.token;
          if (!token) {
            throw new Error('Missing authentication token');
          }
          this.verifiedOtp = true;
          this.authService.finaliseLogin(token);
          this.username = this.authService.getUsername();
          this.router.navigate(['/']);
        } catch (parseErr) {
          console.error('Failed to parse OTP response:', parseErr);
          this.verifiedOtp = false;
          this.otpError = 'error: unexpected response from server.';
        }
      },
      error: (ex) => {
        console.error('OTP failed:', ex);
        this.isSubmitting = false;
        this.verifiedOtp = false;

        const parsed = parseHttpError(ex, 'Invalid or expired OTP');
        if (parsed.kind === 'system') {
          this.systemError = parsed;
        } else {
          this.otpError = parsed.message;
        }
      }
    });
  }
}
