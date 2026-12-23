function classify(features, node = tree) {
  while (Array.isArray(node)) node = node[features[node[0]] <= node[1] ? 2 : 3];
  return node >= 0.5;
}
// Search a trapezoid to avoid most sky, buildings and roadside objects.
function detect(data) {
  const gray = new Uint8Array(480 * 270),
    mask = new Uint8Array(gray.length);
  for (let y = 116; y < 263; y++) {
    const edge = Math.floor(177 - (y - 100) * 0.93);
    for (let x = edge; x < 480 - edge; x++) {
      let j = 480 * y + x,
        k = j * 4;
      gray[j] = Math.round(
        0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2],
      );
      mask[j] = Number(gray[j] < 96);
    }
  }
  const boxes = [];
  for (let j = 116 * 480; j < mask.length; j++) {
    if (!mask[j]) continue;
    let x = 480,
      y = 270,
      right = 0,
      bottom = 0,
      sum = 0,
      sq = 0,
      n = 0;
    const stack = [j];
    mask[j] = 0;
    while (stack.length) {
      const p = stack.pop(),
        u = p % 480,
        v = Math.floor(p / 480);
      x = Math.min(x, u);
      y = Math.min(y, v);
      right = Math.max(right, u);
      bottom = Math.max(bottom, v);
      n++;
      sum += gray[p];
      sq += gray[p] ** 2;
      for (const q of [p - 1, p + 1, p - 480, p + 480])
        if (mask[q]) {
          mask[q] = 0;
          stack.push(q);
        }
    }
    const w = right - x + 1,
      h = bottom - y + 1;
    if (
      n < 90 ||
      w < 15 ||
      h < 7 ||
      w > 185 ||
      h > 95 ||
      w < h ||
      n < w * h * 0.35
    )
      continue;
    if (
      classify([
        w / h,
        n / (w * h),
        Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)),
        130 - sum / n,
      ])
    )
      boxes.push({ x, y, w, h });
  }
  return boxes.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 5);
}
function parseGPS(text, end) {
  const [head, ...lines] = text.trim().split(/\r?\n/);
  if (head.trim() !== "seconds,lat,lon" || lines.length < 2)
    throw Error("Expected seconds,lat,lon and at least two rows.");
  let last = -1;
  const points = lines.map((line, i) => {
    const fields = line.split(","),
      [t, lat, lon] = fields.map(Number);
    if (
      fields.length !== 3 ||
      fields.some((f) => !f.trim() || !Number.isFinite(+f)) ||
      (i === 0 ? t !== 0 : t <= last || t - last > 5) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      throw Error(
        "Check GPS row " + (i + 2) + " for coordinates or a time gap.",
      );
    last = t;
    return { t, lat, lon };
  });
  if (last < end - 0.001) throw Error("GPS track ends before the video.");
  return points;
}
function at(points, t) {
  if (!points.length) return null;
  let i = points.findIndex((p) => p.t >= t);
  if (i < 0) return points.at(-1);
  if (!i) return points[0];
  const a = points[i - 1],
    b = points[i],
    f = (t - a.t) / (b.t - a.t);
  return {
    t,
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
  };
}
function metres(a, b) {
  return (
    111195 *
    Math.hypot(
      a.lat - b.lat,
      (a.lon - b.lon) * Math.cos(((a.lat + b.lat) * Math.PI) / 360),
    )
  );
}
function waitFor(video, event) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(false), 15000);
    function finish(ok) {
      clearTimeout(timer);
      video["on" + event] = video.onerror = null;
      if (ok) resolve();
      else
        reject(
          Error("Video decoding failed. Try a shorter H.264 MP4 or WebM clip."),
        );
    }
    video["on" + event] = () => finish(true);
    video.onerror = () => finish(false);
  });
}
function iou(a, b) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h + b.w * b.h - w * h || 1);
}
const sessions = {};
async function infer(source, threshold, engine) {
  const detail = engine === "YOLOv8n",
    side = detail ? 640 : 320;
  let session = sessions[engine];
  if (!session) {
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = new URL("vendor/", location.href).href;
    session = sessions[engine] = await ort.InferenceSession.create(
      detail ? "detail.onnx" : "road.onnx",
      {
        executionProviders: ["wasm"],
      },
    );
  }
  const c = document.createElement("canvas"),
    g = c.getContext("2d");
  c.width = c.height = side;
  const w = source.videoWidth || source.naturalWidth,
    h = source.videoHeight || source.naturalHeight;
  const scale = side / Math.max(w, h),
    W = w * scale,
    H = h * scale,
    X = (side - W) / 2,
    Y = (side - H) / 2;
  g.fillStyle = "#727272";
  g.fillRect(0, 0, side, side);
  g.drawImage(source, X, Y, W, H);
  const rgba = g.getImageData(0, 0, side, side).data,
    n = side * side,
    data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) data[i + k * n] = rgba[i * 4 + k] / 255;
  const out = await session.run({
    images: new ort.Tensor("float32", data, [1, 3, side, side]),
  });
  const r = out[session.outputNames[0]].data,
    m = detail ? 8400 : 2100,
    boxes = [];
  for (let i = 0; i < m; i++) {
    const p = r[i + 4 * m],
      q = r[i + 5 * m],
      third = detail ? r[i + 6 * m] : -1,
      score = Math.max(p, q, third);
    if (score < threshold) continue;
    const x = Math.max(0, (r[i] - r[i + 2 * m] / 2 - X) / W),
      y = Math.max(0, (r[i + m] - r[i + 3 * m] / 2 - Y) / H);
    const right = Math.min(1, (r[i] + r[i + 2 * m] / 2 - X) / W),
      bottom = Math.min(1, (r[i + m] + r[i + 3 * m] / 2 - Y) / H);
    if (right > x && bottom > y)
      boxes.push({
        x,
        y,
        w: right - x,
        h: bottom - y,
        score,
        kind:
          score === p ? "Pothole" : detail && score === q ? "Crack" : "Manhole",
      });
  }
  const keep = [];
  for (const b of boxes.sort((a, b) => b.score - a.score))
    if (!keep.some((a) => a.kind === b.kind && iou(a, b) > 0.45)) keep.push(b);
  return keep;
}
function photo(src) {
  const im = new Image();
  im.src = src;
  return im.decode().then(() => im);
}
function shot(src) {
  const c = document.createElement("canvas"),
    w = src.videoWidth || src.naturalWidth,
    h = src.videoHeight || src.naturalHeight;
  c.width = Math.min(960, w);
  c.height = Math.round((c.width * h) / w);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}
