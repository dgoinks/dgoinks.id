import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  parseAppRouteLocation,
  shouldRedirectAuthenticatedFromAuthRoute,
} from './routing';

describe('DGOINKS Foundation Routing Parser & Auth Route Guard', () => {
  test('parses valid public, auth, portal, admin, and product routes cleanly', () => {
    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '', hash: '' }).route,
      'home'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '?ref=AFF123', hash: '' }).route,
      'home'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '', hash: '#login' }).route,
      'login'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '', hash: '#register' }).route,
      'register'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '', hash: '#forgot-password' }).route,
      'forgot-password'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '', hash: '#forbidden' }).route,
      'forbidden'
    );

    const productPath = parseAppRouteLocation({
      pathname: '/product/rosella-drink',
      search: '',
      hash: '',
    });
    assert.equal(productPath.route, 'products');
    assert.equal(productPath.productQuery, 'rosella-drink');

    const verifyPath = parseAppRouteLocation({
      pathname: '/',
      search: '',
      hash: '#verify/dgv_abc123',
    });
    assert.equal(verifyPath.route, 'verify');
    assert.equal(verifyPath.verifyToken, 'dgv_abc123');
  });

  test('parses resetToken from login/forgot-password URLs and sends unknown routes to not-found', () => {
    const resetState = parseAppRouteLocation({
      pathname: '/',
      search: '',
      hash: '#login?resetToken=dgr_secret123',
    });
    assert.equal(resetState.route, 'login');
    assert.equal(resetState.resetToken, 'dgr_secret123');

    assert.equal(
      parseAppRouteLocation({ pathname: '/', search: '', hash: '#halaman-tidak-ditemukan' }).route,
      'not-found'
    );
    assert.equal(
      parseAppRouteLocation({ pathname: '/halaman-palsu', search: '', hash: '' }).route,
      'not-found'
    );
  });

  test('redirects already authenticated users away from login, register, and forgot-password', () => {
    assert.equal(shouldRedirectAuthenticatedFromAuthRoute('login', { id: 'u1' }), true);
    assert.equal(shouldRedirectAuthenticatedFromAuthRoute('register', { id: 'u1' }), true);
    assert.equal(shouldRedirectAuthenticatedFromAuthRoute('forgot-password', { id: 'u1' }), true);
    assert.equal(shouldRedirectAuthenticatedFromAuthRoute('portal', { id: 'u1' }), false);
    assert.equal(shouldRedirectAuthenticatedFromAuthRoute('login', null), false);
  });
});
