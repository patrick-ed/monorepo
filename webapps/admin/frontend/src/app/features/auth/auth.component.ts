import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

export interface AuthCredentials {
  username?: string | null;
  password?: string | null;
}

@Component({
  selector: 'app-auth',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule
  ],
  templateUrl: './auth.component.html',
  styleUrls: ['./auth.component.scss']
})
export class AuthComponent {
  @Input() errorMessage: string | null = null;
  @Input() loading = false;
  @Output() formSubmit = new EventEmitter<AuthCredentials>();
  @Output() formChange = new EventEmitter<void>();

  authForm = new FormGroup({
    username: new FormControl('', [Validators.required]),
    password: new FormControl('', [Validators.required, Validators.minLength(6)]),
  });

  get usernameControl() {
    return this.authForm.controls.username;
  }

  get passwordControl() {
    return this.authForm.controls.password;
  }

  onInput(): void {
    this.formChange.emit();
  }

  onSubmit(): void {
    if (this.authForm.valid) {
      this.formSubmit.emit(this.authForm.value);
    } else {
      this.authForm.markAllAsTouched();
    }
  }
}