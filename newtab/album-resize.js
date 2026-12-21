// Catmull-Rom cubic interpolation. Sample at pixel centres, clamping the
// neighbourhood at the edges so the opposite edge never bleeds through.
function taps(length, output, scale) {
  const indices = new Int32Array(output * 4);
  const weights = new Float32Array(output * 4);
  for (let i = 0; i < output; i++) {
    const position = (i + .5 - output / 2) / scale + (length - 1) / 2;
    const base = Math.floor(position);
    const t = position - base;
    const k = i * 4;
    for (let j = 0; j < 4; j++)
      indices[k + j] = Math.max(0, Math.min(length - 1, base + j - 1));
    weights[k] = -.5 * t * (1 - t) ** 2;
    weights[k + 1] = 1 + t * t * (1.5 * t - 2.5);
    weights[k + 2] = t * (.5 + t * (2 - 1.5 * t));
    weights[k + 3] = -.5 * t * t * (1 - t);
  }
  return { indices, weights };
}

function enlarge(source, width, height) {
  const scale = Math.max(width / source.width, height / source.height);
  const x = taps(source.width, width, scale);
  const y = taps(source.height, height, scale);
  const output = new ImageData(width, height);
  const stride = width * 4;
  // Only four horizontally interpolated rows are needed for each output row.
  const rows = Array.from({ length: 4 }, () => new Float32Array(stride));
  const cached = [-1, -1, -1, -1];
  function row(index) {
    const slot = index % 4, line = rows[slot];
    if (cached[slot] === index) return line;
    cached[slot] = index;
    const offset = index * source.width;
    line.fill(0);
    for (let i = 0; i < stride; i += 4) {
      for (let j = i; j < i + 4; j++) {
        const p = (offset + x.indices[j]) * 4;
        const weight = x.weights[j];
        const alpha = source.data[p + 3] * weight;
        for (let c = 0; c < 3; c++) line[i + c] += source.data[p + c] * alpha;
        line[i + 3] += alpha;
      }
    }
    return line;
  }
  for (let i = 0; i < height; i++) {
    const k = i * 4;
    const a = row(y.indices[k]), b = row(y.indices[k + 1]);
    const c = row(y.indices[k + 2]), d = row(y.indices[k + 3]);
    const w = y.weights;
    const mix = p => a[p] * w[k] + b[p] * w[k + 1] + c[p] * w[k + 2] + d[p] * w[k + 3];
    for (let p = 0; p < stride; p += 4) {
      const target = i * stride + p;
      const alpha = mix(p + 3);
      output.data[target + 3] = alpha;
      if (alpha > 0)
        for (let channel = 0; channel < 3; channel++)
          output.data[target + channel] = mix(p + channel) / alpha;
    }
  }
  return output;
}

self.onmessage = async ({ data: { src, width, height } }) => {
  try {
    if (!/^(https:\/\/i\.scdn\.co\/|data:image\/)/.test(src)) throw Error();
    const response = await fetch(src, { cache: "force-cache", credentials: "omit", referrerPolicy: "no-referrer" });
    if (!response.ok) throw Error();
    const bitmap = await createImageBitmap(await response.blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const result = enlarge(ctx.getImageData(0, 0, canvas.width, canvas.height), width, height);
    self.postMessage(result, [result.data.buffer]);
  } catch {
    self.postMessage(null);
  }
};
