const { startsWith, PNG } = require('./image-sniff');

/* reserved=0, type=1 (icon). type=2 is a cursor and is not accepted. */
const ICO = [0x00, 0x00, 0x01, 0x00];

function sniffIconType(buf) {
  if (startsWith(buf, PNG)) return 'png';
  if (startsWith(buf, ICO)) return 'ico';
  return null;
}

module.exports = { sniffIconType };
