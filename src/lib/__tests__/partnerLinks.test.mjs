// src/lib/__tests__/partnerLinks.test.mjs
//
// Covers src/lib/partnerLinks.ts — the two provider sign-up links. These links are opened through open-external (https
// only), so the tests parse each one as a URL and check scheme, host and the
// attribution parameters rather than comparing whole strings.
//
// Run: node --experimental-strip-types --test src/lib/__tests__/partnerLinks.test.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLUXION_REFERRAL_URL,
  AGENTROUTER_REFERRAL_URL,
} from '../partnerLinks.ts';

describe('FLUXION_REFERRAL_URL', () => {
  const u = new URL(FLUXION_REFERRAL_URL);

  test('is an https link to the Sidrune registration page', () => {
    assert.equal(u.protocol, 'https:');
    assert.equal(u.hostname, 'global.sidrune.ai');
    assert.equal(u.pathname, '/register');
  });

  test('is the tracked sign-up link Evin gave (2026-11-30), character for character', () => {
    assert.equal(
      FLUXION_REFERRAL_URL,
      'https://global.sidrune.ai/register?aff=4X9XFNNLNDWJ&promo=NATIVELY_COMMUNITY',
    );
  });

  test("carries Natively's affiliate code and promo, once each", () => {
    assert.deepEqual(Object.fromEntries(u.searchParams), {
      aff: '4X9XFNNLNDWJ',
      promo: 'NATIVELY_COMMUNITY',
    });
    for (const key of ['aff', 'promo']) {
      assert.equal(u.searchParams.getAll(key).length, 1, key);
    }
  });
});

describe('AGENTROUTER_REFERRAL_URL', () => {
  const u = new URL(AGENTROUTER_REFERRAL_URL);

  test('is an https link to the AgentRouter registration page', () => {
    assert.equal(u.protocol, 'https:');
    assert.equal(u.hostname, 'agentrouter.org');
    assert.equal(u.pathname, '/register');
  });

  test("uses Natively's own referral code, not the docs-navigation one", () => {
    assert.deepEqual(Object.fromEntries(u.searchParams), { aff: '9ZCx' });
    assert.notEqual(u.searchParams.get('aff'), 'IPN5');
  });
});
