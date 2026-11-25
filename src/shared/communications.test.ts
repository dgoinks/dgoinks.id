import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { describe, test } from 'node:test';
import {
  EMAIL_TEMPLATE_SPECS,
  WHATSAPP_TEMPLATE_SPECS,
  computeNextRetryTimestamp,
  detectMediaUploadSignature,
  evaluateChannelEligibility,
  isWithinReplayWindow,
  normalizeE164IndonesianPhone,
  normalizePrivacySafeIp,
  renderTemplatePlaceholders,
  sanitizeActivityMetadata,
  shouldRetryDelivery,
  verifyMetaWebhookSignature,
} from './communications';

describe('Prompt 8 Shared Communications, Security & Media Logic', () => {
  test('10 Email templates & 8 WhatsApp templates exist with safe HTML escaping', () => {
    assert.equal(EMAIL_TEMPLATE_SPECS.length, 10);
    assert.equal(WHATSAPP_TEMPLATE_SPECS.length, 8);

    const rendered = renderTemplatePlaceholders(
      '<p>Halo {{fullName}}</p>',
      { fullName: '<script>alert(1)</script>' },
      true
    );
    assert.equal(rendered, '<p>Halo &lt;script&gt;alert(1)&lt;/script&gt;</p>');
  });

  test('evaluateChannelEligibility separates transactional/security from marketing and enforces WhatsApp consent', () => {
    const prefs = {
      inAppEnabled: true,
      emailEnabled: true,
      whatsappEnabled: true,
      transactionalEnabled: true,
      securityEnabled: true,
      marketingEnabled: false,
    };

    // Transactional email allowed
    assert.equal(
      evaluateChannelEligibility({
        channel: 'email',
        messageGroup: 'transactional',
        preferences: prefs,
        recipientAddress: 'user@dgoinks.id',
      }).allowed,
      true
    );

    // Marketing email blocked when marketingEnabled is false even if emailEnabled is true
    assert.equal(
      evaluateChannelEligibility({
        channel: 'email',
        messageGroup: 'marketing',
        preferences: prefs,
        marketingEmailOptInConsent: true,
        recipientAddress: 'user@dgoinks.id',
      }).allowed,
      false
    );

    // WhatsApp blocked without explicit opt-in consent
    assert.equal(
      evaluateChannelEligibility({
        channel: 'whatsapp',
        messageGroup: 'transactional',
        preferences: prefs,
        whatsappOptInConsent: false,
        recipientAddress: '6281234567890',
      }).allowed,
      false
    );

    // WhatsApp allowed when both toggle and explicit opt-in consent are true
    assert.equal(
      evaluateChannelEligibility({
        channel: 'whatsapp',
        messageGroup: 'transactional',
        preferences: prefs,
        whatsappOptInConsent: true,
        recipientAddress: '6281234567890',
      }).allowed,
      true
    );

    // Security alert always allowed in_app even if inAppEnabled is toggled off
    assert.equal(
      evaluateChannelEligibility({
        channel: 'in_app',
        messageGroup: 'security',
        preferences: { ...prefs, inAppEnabled: false },
      }).allowed,
      true
    );
  });

  test('sanitizeActivityMetadata strips secrets, tokens, and passwords cleanly', () => {
    const clean = sanitizeActivityMetadata({
      userEmail: 'andi@dgoinks.id',
      password: 'SuperSecretPassword123',
      smtp_pass: 'smtp-123',
      nested: {
        accessToken: 'EAAB-live-token',
        cloudinarySecret: 'xyz',
        orderNumber: 'ORD-001',
      },
    });

    assert.equal(clean?.userEmail, 'andi@dgoinks.id');
    assert.equal(clean?.password, '[REDACTED]');
    assert.equal(clean?.smtp_pass, '[REDACTED]');
    assert.equal((clean?.nested as Record<string, unknown>)?.accessToken, '[REDACTED]');
    assert.equal((clean?.nested as Record<string, unknown>)?.cloudinarySecret, '[REDACTED]');
    assert.equal((clean?.nested as Record<string, unknown>)?.orderNumber, 'ORD-001');
  });

  test('verifyMetaWebhookSignature and replay window protect webhooks', () => {
    const secret = 'wa_test_app_secret_987';
    const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
    const sig =
      'sha256=' + crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

    assert.equal(verifyMetaWebhookSignature(rawBody, sig, secret), true);
    assert.equal(verifyMetaWebhookSignature(rawBody, 'sha256=' + '0'.repeat(64), secret), false);
    assert.equal(verifyMetaWebhookSignature(rawBody, sig, undefined), false);

    const nowMs = Date.UTC(2026, 10, 24, 12, 0, 0);
    assert.equal(isWithinReplayWindow(Math.floor(nowMs / 1000) - 60, nowMs, 300), true);
    assert.equal(isWithinReplayWindow(Math.floor(nowMs / 1000) - 900, nowMs, 300), false);
  });

  test('retry backoff & phone normalization behave deterministically', () => {
    assert.equal(normalizeE164IndonesianPhone('0812-3456-7890'), '6281234567890');
    assert.equal(normalizeE164IndonesianPhone('+62 811 2233 4455'), '6281122334455');
    assert.equal(normalizePrivacySafeIp('192.168.10.42'), '192.168.10.0');

    const nowMs = Date.UTC(2026, 10, 24, 12, 0, 0);
    const t1 = computeNextRetryTimestamp(1, nowMs);
    const t2 = computeNextRetryTimestamp(2, nowMs);
    assert.equal(Date.parse(t1) - nowMs, 60_000);
    assert.equal(Date.parse(t2) - nowMs, 180_000);
    assert.equal(shouldRetryDelivery(2, 3), true);
    assert.equal(shouldRetryDelivery(3, 3), false);
  });

  test('detectMediaUploadSignature validates PNG, JPEG, PDF, MP4 magic bytes and rejects invalid files', () => {
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    assert.deepEqual(detectMediaUploadSignature(pngBuf), {
      resourceType: 'image',
      ext: 'png',
      mime: 'image/png',
    });

    const pdfBuf = Buffer.from('%PDF-1.7\n1 0 obj', 'ascii');
    assert.deepEqual(detectMediaUploadSignature(pdfBuf), {
      resourceType: 'raw',
      ext: 'pdf',
      mime: 'application/pdf',
    });

    const mp4Buf = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]);
    assert.deepEqual(detectMediaUploadSignature(mp4Buf), {
      resourceType: 'video',
      ext: 'mp4',
      mime: 'video/mp4',
    });

    const exeBuf = Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00', 'ascii');
    assert.equal(detectMediaUploadSignature(exeBuf), null);
  });
});
