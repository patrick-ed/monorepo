import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

export interface OtpCredentials {
  username?: string | null;
  otp?: string | null;
}

@Component({
  selector: 'app-otp',
  imports: [ReactiveFormsModule],
  templateUrl: './otp.component.html',
  styleUrl: './otp.component.scss'
})
export class OtpComponent {
  @Input() errorMessage: string | null = null;
  @Input() loading = false;
  @Output() formSubmit = new EventEmitter<OtpCredentials>();
  @Output() formChange = new EventEmitter<void>();
  @Output() back = new EventEmitter<void>();

  otpForm = new FormGroup({
    otp: new FormControl('', [Validators.required, Validators.pattern('^[0-9]{6}$')]),
  });

  get otpControl() {
    return this.otpForm.controls.otp;
  }

  onInput(): void {
    this.formChange.emit();
  }

  onBack(): void {
    this.back.emit();
  }

  onSubmit(): void {
    if (this.otpForm.valid) {
      this.formSubmit.emit(this.otpForm.value);
    } else {
      this.otpForm.markAllAsTouched();
    }
  }
}
