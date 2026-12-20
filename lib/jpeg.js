// Removes EXIF/GPS and other metadata segments from a JPEG data URL, so a photo
// posted by anything other than our own page cannot leak a location.
// Keeps JFIF (APP0) and Adobe colour (APP14). Returns the input unchanged if it is not a valid JPEG.
export function stripJpegMetadata(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return dataUrl;
  const b = Buffer.from(m[1], 'base64');
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return dataUrl;
  const out = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return dataUrl;
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xda) { out.push(b.subarray(i)); break; } // image data starts: copy the rest
    if (marker === 0xd9) { out.push(b.subarray(i)); break; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) return dataUrl;
    const drop = (marker >= 0xe1 && marker <= 0xef && marker !== 0xee) || marker === 0xfe;
    if (!drop) out.push(b.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return `data:image/jpeg;base64,${Buffer.concat(out).toString('base64')}`;
}
