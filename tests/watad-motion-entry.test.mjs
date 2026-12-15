import test from 'node:test';
import assert from 'node:assert/strict';
import { findMountedMotion, motionCodespaceLink } from '../watad/motion-entry.js';

const codespace = 'https://silver-forest-123-7860.app.github.dev';
const mounted = 'https://studio.example.test';
const marker = (body, status = 200, type = 'application/json; charset=utf-8') =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': type } });

test('private Codespaces host and path are validated and canonicalized', () => {
  for (const suffix of ['', '/', '/motion', '/motion/'])
    assert.equal(motionCodespaceLink(codespace + suffix), codespace + '/motion');
  assert.equal(motionCodespaceLink(' HTTPS://silver-forest-123-7860.APP.GITHUB.DEV/ '), codespace + '/motion');
  for (const value of [
    null,
    [],
    {},
    '',
    codespace + '/motion//',
    codespace + '/unrelated',
    codespace + '/./motion',
    codespace + '/mo%74ion',
    codespace + '?token=not-a-key',
    codespace + '#motion',
    codespace + ':443/motion',
    codespace + '.evil.example/motion',
    codespace.replace('https://', 'https://user@'),
    codespace.replace('https://', 'http://'),
    codespace.replace('7860', '0'),
    codespace.replace('7860', '07860'),
    codespace.replace('7860', '99999'),
    'https://evil.example/' + codespace,
    '//silver-forest-123-7860.app.github.dev/motion',
    'https://a.b-7860.app.github.dev',
    'https://app.github.dev',
    'javascript:alert(42)',
  ])
    assert.equal(motionCodespaceLink(value), null, String(value));
});

test('mounted service discovery does a same-origin GET without route, topic, or credentials in its URL', async () => {
  let called = 0;
  const found = await findMountedMotion(mounted + '/pages/?topic=private%20idea#draft', async (url, request) => {
    called += 1;
    assert.equal(url.href, mounted + '/motion/status');
    assert.equal(request.method, 'GET');
    assert.equal(request.credentials, 'same-origin');
    assert.equal(request.mode, 'same-origin');
    assert.equal(request.redirect, 'error');
    assert.equal(request.body, undefined);
    return marker({ service: 'watad-motion', path: '/motion', ready: false });
  });
  assert.equal(called, 1);
  assert.equal(found, mounted + '/motion');
});

test('negatives: missing service, soft-404, redirect, auth error, and static Pages', async () => {
  for (const fixture of [
    () => marker({ service: 'unrelated', path: '/motion' }),
    () => marker({ service: 'watad-motion', path: '//unrelated.test/motion' }),
    () => marker({ service: 'watad-motion', path: '/motion?secret=1' }),
    () => marker(null),
    () => marker({ service: 'watad-motion', path: '/motion' }, 200, 'text/html'),
    () => marker({ service: 'watad-motion', path: '/motion' }, 401),
    () => { throw new TypeError('redirect failed'); },
  ])
    assert.equal(await findMountedMotion(mounted, fixture), null);
  let probes = 0;
  const never = () => {
    probes += 1;
    return marker({ service: 'watad-motion', path: '/motion' });
  };
  assert.equal(await findMountedMotion('https://xv51mo.github.io/modrek-ai/', never), null);
  assert.equal(await findMountedMotion('http://untrusted.example', never), null);
  assert.equal(await findMountedMotion('file:///index.html', never), null);
  assert.equal(probes, 0, 'These environments must not be probed');
  assert.equal(await findMountedMotion('http://127.0.0.1:7860/', () =>
    marker({ service: 'watad-motion', path: '/motion' })), 'http://127.0.0.1:7860/motion');
});
