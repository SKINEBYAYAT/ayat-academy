import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blobUrlFromRef, isPrivateBlobUrl } from '@/lib/media/storage';

test('Blob references accept public and private Vercel Blob hosts', () => {
  const publicUrl = 'https://store.public.blob.vercel-storage.com/ayat-academy/image/a.png';
  const privateUrl = 'https://store.private.blob.vercel-storage.com/ayat-academy/resource/a.pdf';
  assert.equal(blobUrlFromRef('blob:' + publicUrl), publicUrl);
  assert.equal(blobUrlFromRef('blob:' + privateUrl), privateUrl);
  assert.equal(isPrivateBlobUrl(privateUrl), true);
  assert.equal(isPrivateBlobUrl(publicUrl), false);
});

test('Blob references reject non-Vercel hosts and credential-bearing URLs', () => {
  assert.equal(blobUrlFromRef('https://attacker.example/file.pdf'), null);
  assert.equal(blobUrlFromRef('https://user:pass@store.private.blob.vercel-storage.com/file.pdf'), null);
  assert.equal(blobUrlFromRef('http://store.private.blob.vercel-storage.com/file.pdf'), null);
  assert.equal(blobUrlFromRef('https://store.private.blob.vercel-storage.com:8443/file.pdf'), null);
  assert.equal(blobUrlFromRef(null), null);
});
