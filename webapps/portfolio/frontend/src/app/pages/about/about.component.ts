import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { CardComponent } from '../../core/components/card/card.component';

interface SocialLink {
  name: string,
  link: string,
}

@Component({
  selector: 'app-about',
  imports: [
    CardComponent,
    CommonModule
  ],
  templateUrl: './about.component.html',
  styleUrl: './about.component.scss'
})
export class AboutComponent {
  private readonly birthDate = new Date('2006-04-25');
  private readonly joinYear = 2024;
  private readonly joinMonth = 8; // September (0-indexed)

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
