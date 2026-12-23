"use strict";
const $ = (id) => document.getElementById(id),
  scene = $("scene"),
  movie = $("movie");
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
const status = (s) => ($("notice").textContent = s);
const blank = () => ({
  name: "Surface review",
  mode: "Local survey",
  track: [],
  km: 0,
  items: [],
  date: new Date().toLocaleString(),
});
let run = blank(),
  current = null,
  frame = null,
  marking = false,
  busy = false,
  stop = false,
  url,
  dirty = false;
const openItems = (r) =>
  r.items.filter((i) => i.status === "Confirmed" && i.kind !== "Manhole");
const pending = (r) => r.items.filter((i) => i.status === "Pending").length;
const score = (r) =>
  !r.complete || !r.km || pending(r)
    ? "—"
    : Math.max(0, Math.round(100 - (4 * openItems(r).length) / r.km));
const pct = (b) => (b.score == null ? "" : Math.round(b.score * 100) + "%");
const visible = () =>
  run.items.filter(
    (i) => $("filter").value === "All" || i.status === $("filter").value,
  );
function dialog(html) {
  $("body").innerHTML = html;
  $("modal").showModal();
}
function newRun() {
  dialog(`<small>NEW SURVEY</small><h2>Inspect a road</h2><p>Choose a photo or a video up to 5 minutes. Files stay on this computer.</p>
 <input id="name" placeholder="Route or survey name" maxlength=70><label>Photo or video<input type=file id=file accept="image/*,video/*"></label>
 <label>Optional video track · <a href="sample.csv" download>CSV example</a><input type=file id=gps accept=".csv"></label>
 <label>Detector <select id=engine><option value="YOLO11n">Fast · potholes and covers</option><option value="YOLOv8n">Experimental · includes cracks</option></select></label>
 <div class=row><label>Confidence <select id=threshold><option value=".25">25%</option><option value=".4">40%</option><option value=".6">60%</option></select></label>
 <label>Frames / sec <select id=rate><option>1</option><option selected>2</option><option>4</option></select></label></div><p id=problem></p>
 <button class=dark id=start>Analyse</button><hr><button id=demo>Real photo benchmark</button><button id=sample>Synthetic GPS demo</button>`);
  $("start").onclick = () => {
    const file = $("file").files[0];
    if (file?.type.startsWith("image") && $("gps").files[0]) {
      $("problem").textContent = "Remove the GPS file for a still photo.";
      return;
    }
    if (!file) {
      $("problem").textContent = "Select a file first.";
      return;
    }
    scan(
      file.type.startsWith("image") ? "Photo" : "Video",
      file,
      $("gps").files[0],
      $("name").value.trim() || file.name,
      +$("threshold").value,
      +$("rate").value,
      $("engine").value,
    );
  };
  $("demo").onclick = () =>
    scan("Benchmark", null, null, null, 0.25, 2, $("engine").value);
  $("sample").onclick = () => scan("Synthetic");
}
$("newRun").onclick = newRun;
function record(b, img, t, label) {
  const item = {
    ...b,
    shot: img,
    t,
    label,
    pos: at(run.track, t),
    id: run.items.length + 1,
    status: "Pending",
    note: "",
    priority: "Unrated",
    original: b.kind,
  };
  run.items.push(item);
  return item;
}
function clearVideo() {
  movie.pause();
  movie.removeAttribute("src");
  movie.load();
  $("play").hidden = true;
  if (url) URL.revokeObjectURL(url);
  url = null;
}
async function scan(
  mode,
  file,
  gps,
  name,
  threshold = 0.25,
  rate = 2,
  engine = "YOLO11n",
) {
  if (
    busy ||
    (dirty &&
      !confirm("Replace unsaved changes? Save a snapshot first to keep them."))
  )
    return;
  $("modal").close();
  busy = true;
  stop = false;
  document.body.classList.add("busy");
  $("bar").hidden = false;
  $("bar").value = 0;
  $("notice").innerHTML =
    "<button id=stop>Cancel</button> <span id=state>Preparing local model…</span>";
  $("stop").onclick = () => (stop = true);
  const old = run,
    oldFrame = frame,
    oldCurrent = current;
  clearVideo();
  run = blank();
  current = frame = null;
  run.mode = mode;
  run.engine = mode === "Synthetic" ? "Tree" : engine;
  run.threshold = threshold;
  run.rate = rate;
  run.name =
    name ||
    (mode === "Benchmark" ? "Road surface study" : "Valley Road · GPS demo");
  $("filter").value = "All";
  try {
    if (mode === "Benchmark" || mode === "Photo") {
      const d =
        mode === "Benchmark"
          ? await (await fetch("examples/_annotations.coco.json")).json()
          : { images: [{}] };
      if (file) url = URL.createObjectURL(file);
      let tp = 0,
        fp = 0,
        fn = 0;
      run.gallery = [];
      for (const [j, f] of d.images.entries()) {
        const im = await photo(url || "examples/" + f.file_name),
          img = shot(im),
          label = "Photo " + (j + 1);
        const boxes = await infer(im, threshold, engine);
        const truth = (d.annotations || [])
          .filter((a) => a.image_id === f.id)
          .map(({ bbox: [x, y, w, h] }) => ({
            x: x / f.width,
            y: y / f.height,
            w: w / f.width,
            h: h / f.height,
          }));
        run.gallery.push({ shot: img, label, t: 0, truth: [...truth] });
        for (const b of boxes) {
          record(b, img, 0, label);
          if (b.kind === "Pothole") {
            truth.sort((a, c) => iou(c, b) - iou(a, b));
            if (truth.length && iou(truth[0], b) >= 0.5) {
              tp++;
              truth.shift();
            } else fp++;
          }
        }
        fn += truth.length;
        $("bar").value = (j + 1) / d.images.length;
        if (stop) throw Error("Cancelled.");
      }
      frame = run.gallery[0];
      if (mode === "Benchmark") run.metrics = { tp, fp, fn };
    } else {
      const synthetic = mode === "Synthetic";
      const ready = waitFor(movie, "loadeddata");
      movie.src = synthetic ? "sample.webm" : (url = URL.createObjectURL(file));
      await ready;
      const duration = movie.duration;
      if (!(duration > 0 && duration <= 300))
        throw Error("Choose a clip of up to five minutes.");
      if (gps || synthetic) {
        const pts = parseGPS(
          synthetic
            ? await (await fetch("sample.csv")).text()
            : await gps.text(),
          duration,
        );
        run.track = pts.filter((p) => p.t < duration);
        run.track.push(at(pts, duration));
        run.track
          .slice(1)
          .forEach((p, i) => (run.km += metres(p, run.track[i]) / 1000));
      }
      const c = document.createElement("canvas");
      c.width = 480;
      c.height = 270;
      const g = c.getContext("2d", { willReadFrequently: true });
      frame = run.cover = { shot: shot(movie), t: 0, label: "0.0 s" };
      for (let t = 0; t < duration; t += 1 / rate) {
        if (stop) throw Error("Cancelled.");
        if (t) {
          const seek = waitFor(movie, "seeked");
          movie.currentTime = t;
          await seek;
          if (Math.abs(movie.currentTime - t) > 0.1)
            throw Error("This video cannot seek accurately. Try WebM.");
        }
        $("bar").value = t / duration;
        $("state").textContent =
          "Scanning " + t.toFixed(1) + " / " + duration.toFixed(1) + " s";
        let boxes;
        if (synthetic) {
          g.drawImage(movie, 0, 0, 480, 270);
          boxes = detect(g.getImageData(0, 0, 480, 270).data).map((b) => ({
            kind: "Pothole",
            x: b.x / 480,
            y: b.y / 270,
            w: b.w / 480,
            h: b.h / 270,
          }));
        } else boxes = await infer(movie, threshold, engine);
        let img;
        for (const b of boxes) {
          const match = run.items
            .slice(-40)
            .reverse()
            .find(
              (e) =>
                e.kind === b.kind &&
                e.last < t &&
                t - e.last <= 1 &&
                (iou(e.box, b) > 0.18 ||
                  (Math.abs(e.box.x + e.box.w / 2 - b.x - b.w / 2) < 0.07 &&
                    Math.abs(e.box.y - b.y) < 0.27)),
            );
          if (match) {
            match.last = t;
            match.box = b;
            continue;
          }
          if (run.items.length >= 250)
            throw Error(
              "Over 250 findings. Split this clip or raise confidence.",
            );
          const e = record(b, (img ??= shot(movie)), t, t.toFixed(2) + " s");
          e.last = t;
          e.box = b;
        }
      }
      movie.currentTime = 0;
      $("play").hidden = false;
    }
    if (stop) throw Error("Cancelled.");
    run.complete = true;
    current = run.items[0];
    dirty = !!file;
    status(
      mode === "Benchmark"
        ? "Five annotated road photos · " +
            engine +
            " at 25% · Select a finding or inspect every photo below."
        : mode === "Synthetic"
          ? "Synthetic footage and coordinates · Legacy decision tree · For workflow testing only."
          : "Scan complete · Check for missed defects and repeated detections. GPS marks the camera position.",
    );
  } catch (e) {
    clearVideo();
    run = old;
    frame = oldFrame;
    current = oldCurrent;
    status(
      location.protocol === "file:"
        ? "Start with START.bat or python start.py, then use the browser window it opens."
        : e.message,
    );
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    $("bar").hidden = true;
    render();
  }
}
let drawing = 0,
  rect;
async function draw() {
  const n = ++drawing,
    g = scene.getContext("2d");
  g.fillStyle = "#10201e";
  g.fillRect(0, 0, 960, 540);
  if (!frame) return;
  const im = await photo(frame.shot);
  if (n !== drawing) return;
  const s = Math.min(960 / im.width, 540 / im.height),
    w = im.width * s,
    h = im.height * s,
    x = (960 - w) / 2,
    y = (540 - h) / 2;
  rect = { x, y, w, h };
  g.drawImage(im, x, y, w, h);
  function outline(b, color, text) {
    const l = x + b.x * w,
      t = y + b.y * h;
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.strokeRect(l, t, b.w * w, b.h * h);
    g.font = "bold 17px Arial";
    g.fillStyle = color;
    const tw = g.measureText(text).width + 18,
      tx = Math.min(960 - tw, l),
      ty = Math.max(0, t - 28);
    g.fillRect(tx, ty, tw, 27);
    g.fillStyle = "#10201e";
    g.fillText(text, tx + 9, ty + 19);
  }
  if (current)
    outline(
      current,
      current.status === "Pending" ? "#ffcc69" : "#b5f875",
      current.kind + " " + pct(current),
    );
  if (!current && frame.truth)
    for (const b of frame.truth) outline(b, "#81ddfc", "Annotation");
}
function select(item) {
  current = item;
  render();
}
function render() {
  marking = false;
  scene.style.cursor = "default";
  $("mark").textContent = "＋ Mark defect";
  if (current) frame = current;
  $("title").textContent = run.name;
  $("mode").textContent =
    run.mode.toUpperCase() +
    " / " +
    (run.engine || "") +
    " " +
    "   /   " +
    run.date;
  const rows = visible(),
    idx = rows.indexOf(current),
    open = openItems(run);
  $("stats").innerHTML = [
    ["Review queue", pending(run)],
    ["Total findings", run.items.length],
    ["Open damage", open.length],
    ["Condition / 100", score(run)],
  ]
    .map(([k, v]) => `<div class=stat><span>${k}</span><b>${v}</b></div>`)
    .join("");
  $("list").innerHTML =
    rows
      .map(
        (e) =>
          `<button class="item ${e === current ? "active" : ""}"><img alt="" src="${e.shot}"><div>${e.kind} · ${e.id}<br><span>${e.label} &nbsp; ${pct(e)}</span></div><em class="${e.status}">${e.status}</em></button>`,
      )
      .join("") ||
    "<p class=pad>No findings in this view. Inspect the footage for missed damage.</p>";
  Array.from($("list").children).forEach((el, i) => {
    if (rows[i]) el.onclick = () => select(rows[i]);
  });
  if (idx >= 0) {
    const el = $("list").children[idx];
    $("list").scrollTop = el.offsetTop - $("list").firstChild.offsetTop - 65;
  }
  $("counter").textContent = idx + 1 + " / " + rows.length;
  $("stamp").textContent = frame?.label || "";
  $("location").textContent = frame?.pos
    ? [frame.pos.lat, frame.pos.lon].map((x) => x.toFixed(5)).join(", ")
    : "No GPS";
  $("review").hidden = !current;
  if (current)
    for (const k of ["kind", "priority", "note"]) $(k).value = current[k];
  $("repairs").replaceChildren();
  for (const e of open.sort(
    (a, b) =>
      ["High", "Medium", "Low", "Unrated"].indexOf(a.priority) -
      ["High", "Medium", "Low", "Unrated"].indexOf(b.priority),
  )) {
    const b = document.createElement("button");
    b.className = "item";
    b.textContent =
      "#" + e.id + " · " + e.priority + " · " + e.kind + " " + e.note;
    b.onclick = () => {
      $("filter").value = "All";
      select(e);
    };
    $("repairs").append(b);
  }
  if (!open.length)
    $("repairs").textContent = "No confirmed damage awaiting repair.";
  draw();
  mapView();
}
function mapView() {
  $("lower").textContent = run.gallery
    ? "Source photos"
    : "GPS track · north up";
  $("dist").textContent = run.km ? run.km.toFixed(3) + " km" : "";
  if (run.gallery) {
    const m = run.metrics;
    $("map").innerHTML =
      (m
        ? `<b>${m.tp} matched · ${m.fp} extra · ${m.fn} missed</b><p>Original pothole predictions at IoU ≥ 0.50. Open a photo to see its reference annotation in blue.</p>`
        : "") +
      run.gallery
        .map(
          (f) =>
            `<button><img alt="${f.label}" width=62 src="${f.shot}"></button>`,
        )
        .join("");
    $("map")
      .querySelectorAll("button")
      .forEach(
        (b, i) =>
          (b.onclick = () => {
            frame = run.gallery[i];
            select(null);
          }),
      );
    return;
  }
  if (!run.km) {
    $("map").textContent =
      "A moving GPS track is required for distance and scoring.";
    return;
  }
  const a = run.track[0],
    x = (p) => (p.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180),
    y = (p) => a.lat - p.lat;
  const xs = run.track.map(x),
    ys = run.track.map(y),
    l = Math.min(...xs),
    t = Math.min(...ys),
    w = Math.max(...xs) - l,
    h = Math.max(...ys) - t,
    s = Math.min(580 / w, 175 / h);
  const X = (p) => 320 + (x(p) - l - w / 2) * s,
    Y = (p) => 106 + (y(p) - t - h / 2) * s;
  $("map").innerHTML =
    `<svg viewBox="0 0 640 215"><polyline points="${run.track.map((p) => X(p) + "," + Y(p)).join(" ")}" fill="none" stroke="#296756" stroke-width="6" stroke-linejoin="round"/>${run.items.map((e) => `<circle cx="${X(e.pos)}" cy="${Y(e.pos)}" r="${e === current ? 10 : 7}" stroke="white" stroke-width="2" fill="${{ Pending: "#ed992d", Confirmed: "#ce5540", Repaired: "#399464", Dismissed: "#959b99" }[e.status]}"><title>#${e.id} ${e.status}</title></circle>`).join("")}</svg><span>Camera position · Select a point to review. Orange pending, red confirmed, green repaired, grey dismissed.</span>`;
  $("map")
    .querySelectorAll("circle")
    .forEach(
      (b, i) =>
        (b.onclick = () => {
          $("filter").value = "All";
          select(run.items[i]);
        }),
    );
}
$("filter").onchange = () => select(visible()[0]);
function move(d) {
  const r = visible();
  if (r.length) select(r[(r.indexOf(current) + d + r.length) % r.length]);
}
$("prev").onclick = () => move(-1);
$("next").onclick = () => move(1);
for (const [id, value] of Object.entries({
  deny: "Dismissed",
  yes: "Confirmed",
  fixed: "Repaired",
}))
  $(id).onclick = () => {
    if (!current) return;
    current.status = value;
    dirty = true;
    select(
      visible().find((e) => e.status === "Pending") || visible()[0] || null,
    );
  };
for (const k of ["kind", "priority", "note"])
  $(k).oninput = () => {
    current[k] = $(k).value;
    dirty = true;
    if (k !== "note") render();
  };
$("note").onchange = render;
$("capture").onclick = () => {
  movie.pause();
  const t = movie.currentTime;
  frame = {
    shot: shot(movie),
    label: t.toFixed(2) + " s",
    t,
    pos: at(run.track, t),
  };
  select(null);
};
$("mark").onclick = () => {
  if (!frame) return;
  marking = !marking;
  scene.style.cursor = marking ? "crosshair" : "default";
  $("mark").textContent = marking
    ? "Click defect centre · Cancel"
    : "＋ Mark defect";
};
scene.onclick = (ev) => {
  if (!marking || !rect) return;
  const x = ((ev.offsetX * 960) / scene.clientWidth - rect.x) / rect.w,
    y = ((ev.offsetY * 540) / scene.clientHeight - rect.y) / rect.h;
  if (x < 0 || x > 1 || y < 0 || y > 1) return;
  $("filter").value = "All";
  dirty = true;
  select(
    record(
      {
        kind: "Pothole",
        manual: true,
        x: Math.max(0, Math.min(0.86, x - 0.07)),
        y: Math.max(0, Math.min(0.9, y - 0.05)),
        w: 0.14,
        h: 0.1,
      },
      frame.shot,
      frame.t,
      frame.label,
    ),
  );
};
function dbAction(action) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("roadsense2", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("runs", { autoIncrement: true });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction("runs", "readwrite"),
        q = action(tx.objectStore("runs"));
      tx.oncomplete = () => {
        db.close();
        resolve(q.result);
      };
      tx.onabort = () => reject(tx.error);
    };
  });
}
$("save").onclick = async () => {
  try {
    await dbAction((s) => s.add(run));
    dirty = false;
    status("Snapshot saved in this browser on this device.");
  } catch {
    status("Storage unavailable. Export your results instead.");
  }
};
async function library(compare) {
  try {
    const keys = await dbAction((s) => s.getAllKeys());
    dialog(
      "<h2>" +
        (compare ? "Compare surveys" : "Saved surveys") +
        "</h2><p>Stored in this browser. Save separate snapshots before and after repairs.</p><div id=entries></div>",
    );
    if (!keys.length) $("entries").textContent = "Save a snapshot first.";
    for (const k of keys.reverse()) {
      const r = await dbAction((s) => s.get(k)),
        el = document.createElement("div");
      el.innerHTML = `<b>${esc(r.name)}</b><p>#${k} · ${esc(r.date)} · ${r.mode} · ${openItems(r).length} open</p><button>${compare ? "Compare" : "Open"}</button><button>Delete</button><hr>`;
      el.querySelector("button").onclick = () => {
        if (compare) {
          const eligible =
            [run, r].every((a) => score(a) !== "—") &&
            run.mode === r.mode &&
            run.engine === r.engine &&
            run.rate === r.rate &&
            run.threshold === r.threshold;
          dialog(
            `<h2>Survey comparison</h2><table><tr><th>Survey</th><th>km</th><th>Open</th><th>Pending</th><th>Score</th></tr>${[run, r].map((a, i) => `<tr><td>${i ? "#" + k : "Current"} · ${esc(a.name)}</td><td>${a.km.toFixed(3)}</td><td>${openItems(a).length}</td><td>${pending(a)}</td><td>${score(a)}</td></tr>`).join("")}</table><p>${eligible ? "Current minus saved score = " + (score(run) - score(r)) + " points. Compare only similar coverage and routes." : "A score difference requires reviewed GPS surveys with matching scan settings."}</p>`,
          );
        } else if (!dirty || confirm("Replace unsaved changes?")) {
          clearVideo();
          run = r;
          dirty = false;
          frame = r.gallery?.[0] || r.cover;
          $("filter").value = "All";
          select(r.items[0]);
          $("modal").close();
          status("Snapshot opened · Original video is not stored.");
        }
      };
      el.querySelectorAll("button")[1].onclick = async () => {
        if (confirm("Delete snapshot #" + k + "?")) {
          await dbAction((s) => s.delete(k));
          el.remove();
        }
      };
      $("entries").append(el);
    }
  } catch {
    status("Browser storage unavailable.");
  }
}
$("archive").onclick = () => library(false);
$("compare").onclick = () => library(true);
function download(data, type, ext) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.download = "RoadSense." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$("export").onclick = () => {
  dialog(
    "<h2>Export survey</h2><p>Exports may include precise GPS coordinates and field notes. Review before sharing.</p><button id=csv>CSV</button><button id=geo>GeoJSON</button><button id=print>Print / PDF</button>",
  );
  const rows = run.items.map((e) => ({
    id: e.id,
    frame: e.label,
    seconds: e.t,
    lat: e.pos?.lat ?? "",
    lon: e.pos?.lon ?? "",
    type: e.kind,
    mode: run.mode,
    survey: run.name,
    source: e.manual ? "Manual" : run.engine,
    original: e.original,
    confidence: e.score ?? "",
    status: e.status,
    priority: e.priority,
    note: e.note,
    x: e.x,
    y: e.y,
    width: e.w,
    height: e.h,
  }));
  const quote = (v) =>
    '"' +
    String(v)
      .replace(/^[\s]*[=+@-]/, (m) => (typeof v === "string" ? "'" + m : m))
      .replaceAll('"', '""') +
    '"';
  $("csv").onclick = () =>
    download(
      [
        Object.keys(rows[0] || { id: 0, frame: "" }).join(","),
        ...rows.map((r) => Object.values(r).map(quote).join(",")),
      ].join("\r\n"),
      "text/csv",
      "csv",
    );
  $("geo").onclick = () => {
    const features = rows.map((r) => ({
      type: "Feature",
      properties: r,
      geometry:
        r.lat === "" ? null : { type: "Point", coordinates: [r.lon, r.lat] },
    }));
    if (run.track.length)
      features.unshift({
        type: "Feature",
        properties: { name: run.name, mode: run.mode },
        geometry: {
          type: "LineString",
          coordinates: run.track.map((p) => [p.lon, p.lat]),
        },
      });
    download(
      JSON.stringify({ type: "FeatureCollection", features }),
      "application/geo+json",
      "geojson",
    );
  };
  $("print").onclick = async () => {
    $("modal").close();
    $("report")?.remove();
    const report = document.createElement("section");
    report.id = "report";
    document.body.append(report);
    report.innerHTML =
      `<h1>RoadSense / ${esc(run.name)}</h1><p>${run.date} · ${run.mode} · ${run.engine} · ${run.km.toFixed(3)} km · Score ${score(run)} / 100 · ${pending(run)} pending · ${openItems(run).length} open</p><p>Heuristic score. Coordinates locate the camera. Inspect on site before repair.</p>` +
      run.items
        .map(
          (e) =>
            `<div><hr><b>#${e.id} · ${e.kind} · ${e.label} · ${pct(e)} · ${e.status} · ${e.priority}</b><p>${e.pos ? e.pos.lat + ", " + e.pos.lon : ""} ${esc(e.note)}</p><img src="${e.shot}"></div>`,
        )
        .join("");
    await Promise.all(
      [...report.querySelectorAll("img")].map((i) => i.decode()),
    );
    for (const [i, img] of [...report.querySelectorAll("img")].entries()) {
      const e = run.items[i],
        c = document.createElement("canvas"),
        g = c.getContext("2d");
      const w = (c.width = img.naturalWidth),
        h = (c.height = img.naturalHeight);
      g.drawImage(img, 0, 0);
      g.strokeStyle = "#ffb000";
      g.lineWidth = 4;
      g.strokeRect(e.x * w, e.y * h, e.w * w, e.h * h);
      c.style.width = "300px";
      img.replaceWith(c);
    }
    window.print();
    report.remove();
  };
};
window.onbeforeunload = (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
};
scan("Benchmark");
