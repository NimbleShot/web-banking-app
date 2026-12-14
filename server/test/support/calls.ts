// A JaaS key pair and settings made for the tests (VC-1): the key is generated per run, signs
// nothing outside the tests, and no test reaches JaaS.
import { generateKeyPairSync } from 'node:crypto';
import type { CallSettings } from '../../src/services/help-desk-calls';

export const CALLS = '/api/v1/calls';
export const TEST_APP_ID = 'vpaas-magic-cookie-0123456789abcdef0123456789abcdef';
export const TEST_KEY_ID = `${TEST_APP_ID}/test01`;
export const HELP_DESK = 'helpdesk@example.com';

/** The test key pair, PEM: the private half as the JaaS console gives it, the public to verify. */
export const TEST_JAAS_KEYS = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

export const testCallSettings = (overrides: Partial<CallSettings> = {}): CallSettings => ({
  appId: TEST_APP_ID,
  keyId: TEST_KEY_ID,
  privateKey: TEST_JAAS_KEYS.privateKey,
  helpDeskEmail: HELP_DESK,
  ...overrides,
});
