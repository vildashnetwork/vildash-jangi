import assert from 'node:assert/strict';
import test from 'node:test';
import { getLinkPreview, LinkPreviewError, parseLinkMetadata } from '../src/chatLinkPreview.js';

test('link previews reject private, reserved, credentialed, and non-standard-port URLs', async () => {
  for (const address of [
    'http://127.0.0.1/',
    'http://192.168.1.1/',
    'https://192.0.2.10/',
    'https://user:password@example.com/',
    'https://example.com:8443/',
  ]) {
    await assert.rejects(getLinkPreview(address), (error) => error instanceof LinkPreviewError);
  }
});

test('link metadata reads Open Graph content and safely resolves relative images', () => {
  const preview = parseLinkMetadata(
    '<meta property="og:title" content="Jangi &amp; members"><meta property="og:image" content="/cover.jpg">',
    new URL('https://example.com/group'),
  );
  assert.equal(preview.title, 'Jangi & members');
  assert.equal(preview.image, 'https://example.com/cover.jpg');
});
