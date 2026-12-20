const path = require('path');

/** The boundary of a multipart/form-data Content-Type, or the 400 error text.
    @param {string | undefined} contentType @returns {{ boundary: string } | { error: string }} */
function multipartBoundary(contentType) {
  const ct = contentType || '';
  if (!ct.includes('multipart/form-data')) return { error: 'multipart/form-data required' };
  const bMatch = ct.match(/boundary=(?:"([^"]+)"|([^\s;]+))/i);
  if (!bMatch) return { error: 'missing boundary' };
  return { boundary: bMatch[1] || bMatch[2] };
}

function parseMultipartFile(buf, boundary) {
  const delim = Buffer.from('--' + boundary),
    CRLFCRLF = Buffer.from('\r\n\r\n');
  let filename = '',
    searchFrom = 0,
    fileParts = 0;
  /** @type {Buffer | null} */
  let data = null;
  while (true) {
    const delimPos = buf.indexOf(delim, searchFrom);
    if (delimPos === -1) break;
    const afterDelim = delimPos + delim.length;
    if (buf[afterDelim] === 0x2d && buf[afterDelim + 1] === 0x2d) break;
    const headerStart = afterDelim + (buf[afterDelim] === 0x0d ? 2 : 0);
    const headerEnd = buf.indexOf(CRLFCRLF, headerStart);
    if (headerEnd === -1) break;
    const headerStr = buf.subarray(headerStart, headerEnd).toString('utf8');
    const bodyStart = headerEnd + 4;
    const nextDelim = buf.indexOf(Buffer.from('\r\n--' + boundary), bodyStart);
    const bodyEnd = nextDelim === -1 ? buf.length : nextDelim;
    const fnMatch = headerStr.match(/filename="([^"]+)"/i);
    if (fnMatch) {
      fileParts++;
      /* Keep basename. A path in the filename escapes the upload directory. */
      filename = path.basename(fnMatch[1]);
      data = buf.subarray(bodyStart, bodyEnd);
    }
    searchFrom = bodyEnd + 2;
  }
  return { filename, data, fileParts };
}

module.exports = { multipartBoundary, parseMultipartFile };
