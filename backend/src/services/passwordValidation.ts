import { AppDataSource } from '../config/typeorm.ops';

export interface PasswordValidationResult {
  isValid: boolean;
  reason?: string;
}

/**
 * Check if a password is in the common passwords list
 * Fast version: Direct string comparison with plain text passwords
 */
export async function validatePasswordStrength(password: string): Promise<PasswordValidationResult> {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Basic length check
    if (password.length < 8) {
      return {
        isValid: false,
        reason: 'Password must be at least 8 characters long'
      };
    }

    // Check if password exists in common passwords (case-insensitive)
    const existingPassword = await AppDataSource.query(
      'SELECT TOP 1 id FROM common_passwords WHERE LOWER(password_text) = LOWER(@0)',
      [password]
    );

    if (existingPassword.length > 0) {
      return {
        isValid: false,
        reason: 'Password is too common and not secure enough. Please choose a more unique password.'
      };
    }

    return { isValid: true };
  } catch (error) {
    console.error('Error validating password strength:', error);
    // If there's an error checking common passwords, allow the password
    // but log the error for debugging
    return { isValid: true };
  }
}

/**
 * Check if password meets basic security requirements
 */
export function validatePasswordRequirements(password: string): PasswordValidationResult {
  // Minimum length
  if (password.length < 8) {
    return {
      isValid: false,
      reason: 'Password must be at least 8 characters long'
    };
  }

  // Check for at least one uppercase letter
  if (!/[A-Z]/.test(password)) {
    return {
      isValid: false,
      reason: 'Password must contain at least one uppercase letter'
    };
  }

  // Check for at least one lowercase letter
  if (!/[a-z]/.test(password)) {
    return {
      isValid: false,
      reason: 'Password must contain at least one lowercase letter'
    };
  }

  // Check for at least one number
  if (!/[0-9]/.test(password)) {
    return {
      isValid: false,
      reason: 'Password must contain at least one number'
    };
  }

  // Check for at least one special character
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password)) {
    return {
      isValid: false,
      reason: 'Password must contain at least one special character'
    };
  }

  return { isValid: true };
}

/**
 * Comprehensive password validation combining requirements and common password checks
 */
export async function validatePassword(password: string): Promise<PasswordValidationResult> {
  // First check basic requirements
  const requirementsCheck = validatePasswordRequirements(password);
  if (!requirementsCheck.isValid) {
    return requirementsCheck;
  }

  // Then check against common passwords
  return await validatePasswordStrength(password);
}

