// RFC 1321 checksum for comparison with Drive's md5Checksum on ordinary files.
// This detects mismatched downloads. Authentication is provided separately by GCM.
const shifts = [7,12,17,22, 5,9,14,20, 4,11,16,23, 6,10,15,21];
const constants = Int32Array.from({length:64}, (_, i) =>
  Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000));

function driveChecksum(bytes) {
  // Only the incomplete final block needs copying. Drive reads are limited to 20 MiB.
  const length = bytes.length, complete = length - length % 64;
  const tail = new Uint8Array(length % 64 < 56 ? 64 : 128);
  tail.set(bytes.subarray(complete));
  tail[length % 64] = 0x80;
  new DataView(tail.buffer).setUint32(tail.length - 8, length * 8, true);
  const state = new Int32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]);
  const words = new Int32Array(16);
  function blocks(view) {
    for (let offset = 0; offset < view.byteLength; offset += 64) {
      for (let i = 0; i < 16; i++) words[i] = view.getInt32(offset + 4*i, true);
      let [a,b,c,d] = state;
      for (let i = 0; i < 64; i++) {
        let f, k;
        if (i < 16) { f = (b & c) | (~b & d); k = i; }
        else if (i < 32) { f = (d & b) | (~d & c); k = (5*i + 1) % 16; }
        else if (i < 48) { f = b ^ c ^ d; k = (3*i + 5) % 16; }
        else { f = c ^ (b | ~d); k = (7*i) % 16; }
        const shift = shifts[(i >> 4) * 4 + (i % 4)];
        const sum = (a + f + constants[i] + words[k]) | 0;
        const next = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
        a = d; d = c; c = b; b = next;
      }
      state[0] += a; state[1] += b; state[2] += c; state[3] += d;
    }
  }
  blocks(new DataView(bytes.buffer, bytes.byteOffset, complete));
  blocks(new DataView(tail.buffer));
  let hex = "";
  for (const word of state)
    for (let shift = 0; shift < 32; shift += 8)
      hex += ((word >>> shift) & 255).toString(16).padStart(2, "0");
  return hex;
}
module.exports = {driveChecksum};
