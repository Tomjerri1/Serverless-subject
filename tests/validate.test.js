import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateUser } from '../src/lib/validate.js';

describe('validateUser', () => {
  it('passes valid user input', () => {
    const errors = validateUser({ userId: 'u1', name: 'Oleg', email: 'oleg@example.com' });
    assert.deepEqual(errors, []);
  });

  it('fails when name is empty', () => {
    const errors = validateUser({ userId: 'u1', name: '', email: 'oleg@example.com' });
    assert.ok(errors.includes('name is required, max 100 chars'));
  });

  it('fails when name exceeds 100 chars', () => {
    const errors = validateUser({ userId: 'u1', name: 'a'.repeat(101), email: 'oleg@example.com' });
    assert.ok(errors.includes('name is required, max 100 chars'));
  });

  it('fails when email is invalid', () => {
    const errors = validateUser({ userId: 'u1', name: 'Oleg', email: 'not-an-email' });
    assert.ok(errors.includes('email is not valid'));
  });

  it('fails when userId is missing', () => {
    const errors = validateUser({ name: 'Oleg', email: 'oleg@example.com' });
    assert.ok(errors.includes('userId is required'));
  });
});