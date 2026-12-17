import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripJpegMetadata } from '../lib/jpeg.js';

const seg = (marker, body) => Buffer.concat([Buffer.from([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
const url = (b) => `data:image/jpeg;base64,${b.toString('base64')}`;

test('strips EXIF/GPS (APP1) and comments, keeps JFIF and image data', () => {
  const jfif = seg(0xe0, Buffer.from([0x4a,0x46,0x49,0x46,0,1,1,0,0,1,0,1,0,0]));
  const exif = seg(0xe1, Buffer.from('Exif..GPSLatitude-secret'));
  const com = seg(0xfe, Buffer.from('hello'));
  const sos = Buffer.concat([seg(0xda, Buffer.from([1, 1, 0, 0, 63, 0])), Buffer.from([1, 2, 3, 0xff, 0xd9])]);
  const input = Buffer.concat([Buffer.from([0xff, 0xd8]), jfif, exif, com, sos]);
  const out = Buffer.from(stripJpegMetadata(url(input)).split(',')[1], 'base64');
  assert.ok(!out.includes('GPSLatitude'));
  assert.ok(!out.includes('hello'));
  assert.ok(out.includes('JFIF'));
  assert.deepEqual(out, Buffer.concat([Buffer.from([0xff, 0xd8]), jfif, sos]));
});

test('leaves malformed input unchanged', () => {
  const bad = url(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1]));
  assert.equal(stripJpegMetadata(bad), bad);
  assert.equal(stripJpegMetadata('data:image/jpeg;base64,AAAA'), 'data:image/jpeg;base64,AAAA');
});
