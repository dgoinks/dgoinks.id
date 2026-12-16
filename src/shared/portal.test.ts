import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canApproveOwnApplication,
  canReviewPartnerApplications,
  isStrongPassword,
  normalizeLoginIdentifier,
  normalizePhoneDigits,
  resolveActivePartnerDashboardKind,
  validateChangePasswordInput,
  validatePrompt3LoginInput,
  validatePrompt3PartnerApplication,
  validatePrompt3RegistrationInput,
  validateResetPasswordInput,
} from './portal';

test('normalizePhoneDigits canonicalizes Indonesian local and international numbers consistently', () => {
  assert.equal(normalizePhoneDigits('0812-3456-7890'), '6281234567890');
  assert.equal(normalizePhoneDigits('+62 812 3456 7890'), '6281234567890');
  assert.equal(normalizePhoneDigits('6281234567890'), '6281234567890');
});

test('isStrongPassword enforces length, upper, lower, and digit rules', () => {
  assert.equal(isStrongPassword('short1A').valid, false);
  assert.equal(isStrongPassword('alllowercase1').valid, false);
  assert.equal(isStrongPassword('ALLUPPERCASE1').valid, false);
  assert.equal(isStrongPassword('NoDigitsHere').valid, false);
  assert.equal(isStrongPassword('NaturalGood1').valid, true);
});

test('validatePrompt3RegistrationInput validates required fields, terms, confirmation, and referral format', () => {
  const invalid = validatePrompt3RegistrationInput({
    fullName: 'A',
    email: 'bad-email',
    phoneWhatsapp: '123',
    password: 'weak',
    confirmPassword: 'different',
    acceptTerms: false,
    referralMemberId: 'BADREF',
  });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.fullName);
  assert.ok(invalid.errors.email);
  assert.ok(invalid.errors.phoneWhatsapp);
  assert.ok(invalid.errors.password);
  assert.ok(invalid.errors.confirmPassword);
  assert.ok(invalid.errors.acceptTerms);
  assert.ok(invalid.errors.referralMemberId);

  const missingPrivacy = validatePrompt3RegistrationInput({
    fullName: 'Siti Rahma',
    email: 'Siti@Example.com',
    phoneWhatsapp: '081234567890',
    password: 'NaturalGood1',
    confirmPassword: 'NaturalGood1',
    acceptTerms: true,
    acceptPrivacy: false,
  });
  assert.equal(missingPrivacy.valid, false);
  assert.ok(missingPrivacy.errors.acceptPrivacy);

  const valid = validatePrompt3RegistrationInput({
    fullName: 'Siti Rahma',
    email: 'Siti@Example.com',
    phoneWhatsapp: '081234567890',
    password: 'NaturalGood1',
    confirmPassword: 'NaturalGood1',
    acceptTerms: true,
    acceptPrivacy: true,
    referralMemberId: 'id00001',
  });
  assert.equal(valid.valid, true);
});

test('normalizeLoginIdentifier and validatePrompt3LoginInput accept Email, verified WhatsApp, or Member ID', () => {
  assert.deepEqual(normalizeLoginIdentifier('  id00007 '), {
    type: 'member_id',
    value: 'ID00007',
  });
  assert.deepEqual(normalizeLoginIdentifier('  User@Dgoinks.com '), {
    type: 'email',
    value: 'user@dgoinks.com',
  });
  assert.deepEqual(normalizeLoginIdentifier(' 0812-3456-7890 '), {
    type: 'phone',
    value: '6281234567890',
  });
  assert.equal(normalizeLoginIdentifier('invalid-id').type, 'invalid');

  assert.equal(
    validatePrompt3LoginInput({ identifier: 'ID00001', password: 'NaturalGood1' }).valid,
    true
  );
  assert.equal(
    validatePrompt3LoginInput({ identifier: 'user@dgoinks.com', password: 'NaturalGood1' }).valid,
    true
  );
  assert.equal(
    validatePrompt3LoginInput({ identifier: '+6281234567890', password: 'NaturalGood1' }).valid,
    true
  );
  assert.equal(
    validatePrompt3LoginInput({ identifier: 'wrong', password: '' }).valid,
    false
  );
});

test('validateChangePasswordInput and validateResetPasswordInput enforce strong passwords', () => {
  assert.equal(
    validateChangePasswordInput({
      currentPassword: 'OldPassword1',
      newPassword: 'OldPassword1',
      confirmNewPassword: 'OldPassword1',
    }).valid,
    false
  );
  assert.equal(
    validateChangePasswordInput({
      currentPassword: 'OldPassword1',
      newPassword: 'NewPassword2',
      confirmNewPassword: 'NewPassword2',
    }).valid,
    true
  );

  assert.equal(
    validateResetPasswordInput({
      token: 'short',
      newPassword: 'NewPassword2',
      confirmNewPassword: 'NewPassword2',
    }).valid,
    false
  );
  assert.equal(
    validateResetPasswordInput({
      token: 'dgr_valid_reset_token_12345',
      newPassword: 'NewPassword2',
      confirmNewPassword: 'NewPassword2',
    }).valid,
    true
  );
});

test('validatePrompt3PartnerApplication enforces category-specific fields and terms', () => {
  const missingCategoryField = validatePrompt3PartnerApplication({
    applicantName: 'Budi Santoso',
    companyOrStoreName: 'Hub Bandung Timur',
    email: 'budi@example.com',
    phoneWhatsapp: '081234567890',
    cityProvince: 'Bandung, West Java',
    district: 'Antapani',
    partnershipTier: 'dgoinks_hub',
    businessSummary: 'Dedicated dry storage facility serving East Bandung resellers.',
    applicantMemberId: 'ID00002',
    acceptTerms: true,
    businessDetails: {
      storageCapacityDesc: '',
      operatingSchedule: '',
    },
  });
  assert.equal(missingCategoryField.valid, false);
  assert.ok(missingCategoryField.errors.businessDetails);

  const valid = validatePrompt3PartnerApplication({
    applicantName: 'Budi Santoso',
    companyOrStoreName: 'Hub Bandung Timur',
    email: 'budi@example.com',
    phoneWhatsapp: '081234567890',
    cityProvince: 'Bandung, West Java',
    district: 'Antapani',
    partnershipTier: 'dgoinks_hub',
    businessSummary: 'Dedicated dry storage facility serving East Bandung resellers.',
    applicantMemberId: 'ID00002',
    acceptTerms: true,
    businessDetails: {
      storageCapacityDesc: '30 sqm dry facility',
      operatingSchedule: 'Mon-Sat 09:00-17:00',
    },
  });
  assert.equal(valid.valid, true);
});

test('RBAC and self-approval governance helpers block unapproved partner dashboards and self-approval', () => {
  assert.equal(resolveActivePartnerDashboardKind('customer_member', null), 'customer_member');
  assert.equal(resolveActivePartnerDashboardKind('dgoinks_hub', 'pending_review'), 'customer_member');
  assert.equal(resolveActivePartnerDashboardKind('dgoinks_hub', 'approved'), 'dgoinks_hub');
  assert.equal(canReviewPartnerApplications('admin'), true);
  assert.equal(canReviewPartnerApplications('customer_member'), false);
  assert.equal(canApproveOwnApplication('u1', 'admin@a.com', 'u1', 'other@a.com'), false);
  assert.equal(canApproveOwnApplication('u1', 'admin@a.com', null, 'admin@a.com'), false);
  assert.equal(canApproveOwnApplication('u1', 'admin@a.com', 'u2', 'applicant@a.com'), true);
});
