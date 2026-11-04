import { describe, expect, it } from 'vitest';
import { CreateTripSchema, RecoveryConfirmSchema, UpsertHotelSchema } from './schemas';

describe('form boundary whitespace', () => {
  it('normalizes labels before checking minimum length', () => {
    expect(CreateTripSchema.parse({ name: '  Japan  trip \t' }).name).toBe('Japan  trip');
    expect(CreateTripSchema.safeParse({ name: ' \t ' }).success).toBe(false);
  });
  it('normalizes URLs and preserves multiline free text', () => {
    expect(UpsertHotelSchema.parse({ name: ' Hotel ', url: ' https://example.test/ ' })).toMatchObject({
      name: 'Hotel', url: 'https://example.test/',
    });
    const description = '  notes\n  indented text\n';
    expect(CreateTripSchema.parse({ name: 'Trip', description }).description).toBe(description);
  });
  it('normalizes email and OTP boundaries, never a password', () => {
    const password = '  my long password  ';
    expect(RecoveryConfirmSchema.parse({ email: ' person@custom.example ', code: ' 123456 ', new_password: password }))
      .toMatchObject({ email: 'person@custom.example', code: '123456', new_password: password });
  });
});
