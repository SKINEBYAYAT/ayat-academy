import { z } from 'zod';

export const email = z.string().trim().email().max(254).transform(value => value.toLowerCase());
export const password = z.string()
  .min(8, 'Use at least 8 characters.')
  .max(128)
  .refine(value => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes.')
  .refine(value => /\p{L}/u.test(value), 'Include at least one letter.');
export const fullName = z.string().trim().min(2).max(100);
export const personName = z.string().trim().min(1, 'Enter your name.').max(50).transform(value => { const chars = Array.from(value); return chars.length ? chars[0].toLocaleUpperCase() + chars.slice(1).join('') : value; });
const passwordConfirmation = z.string().min(1).max(128);

export const registerSchema = z.object({
  firstName: personName.optional(),
  lastName: personName.optional(),
  fullName: fullName.optional(),
  email,
  password,
  passwordConfirmation,
}).refine(value => Boolean(value.fullName || (value.firstName && value.lastName)), {
  message: 'Enter your first and last name.',
  path: ['firstName'],
}).refine(value => Boolean(value.fullName) || Boolean(value.firstName && value.lastName), {
  message: 'Enter your first and last name.',
  path: ['lastName'],
}).refine(value => value.password === value.passwordConfirmation, {
  path: ['passwordConfirmation'],
  message: 'Passwords do not match.',
});
export const loginSchema = z.object({ email, password: z.string().min(1).max(200) });
export const verifySchema = z.object({ challenge: z.string().min(40).max(100), code: z.string().regex(/^\d{6}$/), trustDevice: z.boolean().default(false) });
export const challengeSchema = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
export const resetSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password, passwordConfirmation })
  .refine(value => value.password === value.passwordConfirmation, {
    path: ['passwordConfirmation'],
    message: 'Passwords do not match.',
  });
export const forgotSchema = z.object({ email });
