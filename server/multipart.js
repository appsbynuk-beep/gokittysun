'use strict';
/** Minimal, dependency-free multipart/form-data parser (whole body in memory, size-limited upstream). */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!m) throw new HttpError(400, 'Invalid form data.');
  const boundary = Buffer.from('--' + (m[1] || m[2]));
  const fields = {};
  const files = {};

  let pos = buf.indexOf(boundary);
  if (pos < 0) throw new HttpError(400, 'Invalid form data.');

  while (true) {
    pos += boundary.length;
    if (buf[pos] === 45 && buf[pos + 1] === 45) break; // closing "--"
    pos += 2; // CRLF after boundary
    const headEnd = buf.indexOf('\r\n\r\n', pos);
    if (headEnd < 0) break;
    const head = buf.subarray(pos, headEnd).toString('utf8');
    const next = buf.indexOf(boundary, headEnd + 4);
    if (next < 0) break;
    const content = buf.subarray(headEnd + 4, next - 2); // strip CRLF before boundary

    const name = /;\s*name="([^"]*)"/i.exec(head)?.[1];
    const filenameMatch = /;\s*filename="([^"]*)"/i.exec(head);
    if (name != null) {
      if (filenameMatch) {
        if (content.length) {
          files[name] = {
            filename: filenameMatch[1],
            type: (/content-type:\s*([^\r\n]+)/i.exec(head)?.[1] || '').trim(),
            data: Buffer.from(content)
          };
        }
      } else {
        fields[name] = content.toString('utf8');
      }
    }
    pos = next;
  }
  return { fields, files };
}

module.exports = { parseMultipart };
