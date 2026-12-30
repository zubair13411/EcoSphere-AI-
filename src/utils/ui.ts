/**
 * Pure UI utility and validation helpers for EcoSphere AI primitives.
 * Decoupled from React components for deterministic unit testing.
 */

export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function validateRequired(value: string, fieldLabel: string): string | undefined {
  if (!value.trim()) {
    return `Enter ${fieldLabel.toLowerCase()}.`;
  }
  return undefined;
}

export function validateEmail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return 'Enter an email address.';
  }
  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailPattern.test(trimmed)) {
    return 'Enter an email address in a valid format, such as name@example.org.';
  }
  return undefined;
}

export interface PasswordAssessment {
  isValid: boolean;
  strength: 'Too short' | 'Fair' | 'Strong';
  error?: string;
}

/**
 * Evaluates password length (10+ characters, no composition puzzles per Blueprint §10.2).
 */
export function assessPassword(value: string): PasswordAssessment {
  if (value.length < 10) {
    return {
      isValid: false,
      strength: 'Too short',
      error: 'Use at least 10 characters.',
    };
  }
  if (value.length < 14) {
    return {
      isValid: true,
      strength: 'Fair',
    };
  }
  return {
    isValid: true,
    strength: 'Strong',
  };
}

export function formatCharCount(currentLength: number, maxLength: number): {
  text: string;
  isOverLimit: boolean;
} {
  const safeCurrent = Math.max(0, currentLength);
  const safeMax = Math.max(1, maxLength);
  return {
    text: `${safeCurrent} / ${safeMax} characters`,
    isOverLimit: safeCurrent > safeMax,
  };
}

export function computeProgressPercent(value: number, max: number): number {
  if (max <= 0 || Number.isNaN(value) || Number.isNaN(max)) {
    return 0;
  }
  const raw = (value / max) * 100;
  return Math.min(100, Math.max(0, Math.round(raw)));
}
