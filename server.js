import { createServer } from "node:http";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";

const root = process.cwd();
const videoPath = join(root, "playtest.mov");
const timestampPath = join(root, "playtest_phone_visual_timestamps.md");
const publicDir = join(root, "speed-ramp-tool");
const exportDir = join(root, "exports");
const saveDir = join(root, "speed-ramp-saves");
const port = Number(process.env.PORT || 4173);
const exportJobs = new Map();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mov": "video/quicktime",
  ".mp4": "video/mp4"
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body, null, 2);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload)
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > 4_000_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolveBody(data));
    req.on("error", reject);
  });
}

function serveFile(req, res, filePath) {
  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }

  const stat = statSync(filePath);
  const range = req.headers.range;
  const type = mimeTypes[extname(filePath)] || "application/octet-stream";

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (!match) {
      res.writeHead(416);
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Number(match[2]) : stat.size - 1;
    res.writeHead(206, {
      "content-type": type,
      "content-length": end - start + 1,
      "content-range": `bytes ${start}-${end}/${stat.size}`,
      "accept-ranges": "bytes"
    });
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "content-type": type,
    "content-length": stat.size,
    "accept-ranges": "bytes"
  });
  createReadStream(filePath).pipe(res);
}

function ffprobeInfo() {
  if (!existsSync(videoPath)) {
    return {
      file: basename(videoPath),
      duration: 0,
      width: 0,
      height: 0,
      frameRate: "0/0",
      hasAudio: false,
      missing: true,
      message: `Place a source video named ${basename(videoPath)} in the project root.`
    };
  }

  const result = spawnSync("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration",
    "-show_entries", "stream=codec_type,width,height,avg_frame_rate",
    "-of", "json",
    videoPath
  ], { encoding: "utf8" });

  if (result.status !== 0) {
    throw new Error(result.stderr || "ffprobe failed");
  }

  const info = JSON.parse(result.stdout);
  const video = info.streams.find(stream => stream.codec_type === "video");
  const audio = info.streams.find(stream => stream.codec_type === "audio");
  return {
    file: basename(videoPath),
    duration: Number(info.format.duration),
    width: video.width,
    height: video.height,
    frameRate: video.avg_frame_rate,
    hasAudio: Boolean(audio)
  };
}

function seconds(value) {
  return Math.max(0, Number(value || 0));
}

function easingValue(kind, t) {
  const x = Math.min(1, Math.max(0, t));
  if (kind === "quad") return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  if (kind === "cubic") return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  if (kind === "sine") return -(Math.cos(Math.PI * x) - 1) / 2;
  if (kind === "expo") return x === 0 ? 0 : x === 1 ? 1 : x < 0.5
    ? Math.pow(2, 20 * x - 10) / 2
    : (2 - Math.pow(2, -20 * x + 10)) / 2;
  return x;
}

function atempoChain(speed) {
  let remaining = Math.max(0.01, speed);
  const filters = [];
  while (remaining > 2) {
    filters.push("atempo=2");
    remaining /= 2;
  }
  while (remaining < 0.5) {
    filters.push("atempo=0.5");
    remaining /= 0.5;
  }
  filters.push(`atempo=${remaining.toFixed(5)}`);
  return filters.join(",");
}

function buildSegments(duration, ramps, globalSpeed, easing, easeIn, easeOut, hasAudio) {
  const cleanRamps = ramps
    .filter(ramp => !ramp.deleted)
    .map(ramp => ({
      start: Math.max(0, seconds(ramp.start)),
      end: Math.min(duration, seconds(ramp.end)),
      speed: Math.min(100, Math.max(1, Number(ramp.speed ?? globalSpeed))),
      easing: String(ramp.easing || easing),
      easeIn: Math.min(5, Math.max(0, Number(ramp.easeIn ?? easeIn))),
      easeOut: Math.min(5, Math.max(0, Number(ramp.easeOut ?? easeOut)))
    }))
    .filter(ramp => ramp.end - ramp.start > 0.05)
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const ramp of cleanRamps) {
    if (!merged.length || ramp.start > merged[merged.length - 1].end) {
      merged.push({ ...ramp });
    } else {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, ramp.end);
    }
  }

  const segments = [];
  let cursor = 0;
  const push = (start, end, speed) => {
    if (end - start <= 0.02) return;
    const previous = segments[segments.length - 1];
    const roundedSpeed = Number(speed.toFixed(4));
    if (previous && Math.abs(previous.end - start) < 0.001 && Math.abs(previous.speed - roundedSpeed) < 0.001) {
      previous.end = end;
    } else {
      segments.push({ start, end, speed: roundedSpeed });
    }
  };

  for (const ramp of merged) {
    if (cursor < ramp.start) push(cursor, ramp.start, 1);

    const rampDuration = ramp.end - ramp.start;
    const inDur = Math.min(ramp.easeIn, rampDuration / 2);
    const outDur = Math.min(ramp.easeOut, Math.max(0, (rampDuration - inDur) / 2));
    const plateauStart = ramp.start + inDur;
    const plateauEnd = ramp.end - outDur;
    const steps = 10;

    for (let i = 0; i < steps; i++) {
      const a = ramp.start + (inDur * i) / steps;
      const b = ramp.start + (inDur * (i + 1)) / steps;
      if (b <= a) continue;
      const t = (i + 0.5) / steps;
      const speed = 1 + (ramp.speed - 1) * easingValue(ramp.easing, t);
      push(a, b, speed);
    }

    if (plateauEnd > plateauStart) push(plateauStart, plateauEnd, ramp.speed);

    for (let i = 0; i < steps; i++) {
      const a = plateauEnd + (outDur * i) / steps;
      const b = plateauEnd + (outDur * (i + 1)) / steps;
      if (b <= a) continue;
      const t = 1 - (i + 0.5) / steps;
      const speed = 1 + (ramp.speed - 1) * easingValue(ramp.easing, t);
      push(a, b, speed);
    }

    cursor = ramp.end;
  }

  if (cursor < duration) push(cursor, duration, 1);
  return segments.filter(segment => hasAudio || segment.end - segment.start > 0.02);
}

function buildFilter(segments, hasAudio) {
  const filters = [];
  const videoLabels = [];
  const audioLabels = [];

  segments.forEach((segment, index) => {
    filters.push(`[0:v]trim=start=${segment.start.toFixed(3)}:end=${segment.end.toFixed(3)},setpts=(PTS-STARTPTS)/${segment.speed.toFixed(5)}[v${index}]`);
    videoLabels.push(`[v${index}]`);
    if (hasAudio) {
      filters.push(`[0:a]atrim=start=${segment.start.toFixed(3)}:end=${segment.end.toFixed(3)},asetpts=PTS-STARTPTS,${atempoChain(segment.speed)}[a${index}]`);
      audioLabels.push(`[a${index}]`);
    }
  });

  const concatInputs = segments.map((_, index) => hasAudio ? `[v${index}][a${index}]` : `[v${index}]`).join("");
  filters.push(`${concatInputs}concat=n=${segments.length}:v=1:a=${hasAudio ? 1 : 0}[vout]${hasAudio ? "[aout]" : ""}`);
  return filters.join(";");
}

async function prepareExport(body) {
  await mkdir(exportDir, { recursive: true });
  const info = ffprobeInfo();
  const globalSpeed = Math.min(100, Math.max(1, Number(body.globalSpeed || 8)));
  const easing = String(body.easing || "sine");
  const easeIn = Math.min(5, Math.max(0, Number(body.easeIn || 0.4)));
  const easeOut = Math.min(5, Math.max(0, Number(body.easeOut || 0.4)));
  const segments = buildSegments(info.duration, body.ramps || [], globalSpeed, easing, easeIn, easeOut, info.hasAudio);
  const filter = buildFilter(segments, info.hasAudio);
  const outName = `playtest-ramped-${randomUUID().slice(0, 8)}.mp4`;
  const outPath = join(exportDir, outName);
  const outputDuration = segments.reduce((sum, segment) => sum + (segment.end - segment.start) / segment.speed, 0);
  const args = [
    "-y",
    "-i", videoPath,
    "-filter_complex", filter,
    "-map", "[vout]",
    ...(info.hasAudio ? ["-map", "[aout]"] : []),
    "-c:v", "libx264",
    "-preset", "medium",
    "-crf", "18",
    "-pix_fmt", "yuv420p",
    ...(info.hasAudio ? ["-c:a", "aac", "-b:a", "128k"] : []),
    "-movflags", "+faststart",
    "-progress", "pipe:3",
    "-nostats",
    outPath
  ];

  const logPath = join(exportDir, `${outName}.log`);
  await writeFile(logPath, `ffmpeg ${args.map(arg => JSON.stringify(arg)).join(" ")}\n\n`, "utf8");
  return { args, outName, outPath, logPath, segments, outputDuration };
}

function parseProgressTime(line) {
  const [key, rawValue] = line.split("=");
  const value = Number(rawValue);
  if (!Number.isFinite(value)) return null;
  if (key === "out_time_us" || key === "out_time_ms") return value / 1_000_000;
  if (key === "out_time") {
    const match = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(rawValue);
    if (!match) return null;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  return null;
}

async function startExportJob(body) {
  const prepared = await prepareExport(body);
  const id = randomUUID();
  const job = {
    id,
    status: "running",
    progress: 0,
    message: "Starting ffmpeg...",
    url: null,
    file: null,
    segments: prepared.segments.length,
    outputDuration: prepared.outputDuration,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    error: null
  };
  exportJobs.set(id, job);

  const child = spawn("ffmpeg", prepared.args, {
    cwd: root,
    stdio: ["ignore", "ignore", "pipe", "pipe"]
  });

  let stderr = "";
  let progressBuffer = "";

  child.stderr.on("data", chunk => {
    stderr += chunk.toString();
    job.updatedAt = new Date().toISOString();
    job.message = "Encoding...";
  });

  child.stdio[3].on("data", chunk => {
    progressBuffer += chunk.toString();
    const lines = progressBuffer.split(/\r?\n/);
    progressBuffer = lines.pop() || "";

    for (const line of lines) {
      const seconds = parseProgressTime(line);
      if (seconds !== null) {
        job.progress = Math.max(0, Math.min(0.999, seconds / prepared.outputDuration));
        job.message = `Encoding ${Math.round(job.progress * 100)}%`;
      }
      if (line === "progress=end") {
        job.progress = 1;
      }
    }
    job.updatedAt = new Date().toISOString();
  });

  child.on("error", async error => {
    job.status = "error";
    job.error = error.message;
    job.message = "Export failed";
    job.updatedAt = new Date().toISOString();
    await writeFile(prepared.logPath, stderr || error.message, "utf8");
  });

  child.on("close", async code => {
    await writeFile(prepared.logPath, stderr, "utf8");
    job.updatedAt = new Date().toISOString();
    if (code === 0) {
      job.status = "done";
      job.progress = 1;
      job.message = "Export complete";
      job.url = `/exports/${prepared.outName}`;
      job.file = prepared.outPath;
    } else if (job.status !== "error") {
      job.status = "error";
      job.error = stderr.slice(-4000) || `ffmpeg exited with ${code}`;
      job.message = "Export failed";
    }
  });

  return job;
}

function publicJob(job) {
  return {
    id: job.id,
    status: job.status,
    progress: job.progress,
    message: job.message,
    url: job.url,
    file: job.file,
    segments: job.segments,
    outputDuration: job.outputDuration,
    startedAt: job.startedAt,
    updatedAt: job.updatedAt,
    error: job.error
  };
}

async function nextSaveVersion() {
  await mkdir(saveDir, { recursive: true });
  const files = await readdir(saveDir);
  const versions = files
    .map(file => /^playtest-ramp-edit-v(\d+)\.json$/.exec(file))
    .filter(Boolean)
    .map(match => Number(match[1]));
  return versions.length ? Math.max(...versions) + 1 : 1;
}

async function saveVersion(body) {
  const version = await nextSaveVersion();
  const fileName = `playtest-ramp-edit-v${String(version).padStart(3, "0")}.json`;
  const filePath = join(saveDir, fileName);
  const payload = {
    version,
    savedAt: new Date().toISOString(),
    sourceVideo: basename(videoPath),
    timestampFile: basename(timestampPath),
    editorState: body
  };
  await writeFile(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return {
    version,
    fileName,
    file: filePath
  };
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname === "/api/info") {
      sendJson(res, 200, ffprobeInfo());
      return;
    }

    if (url.pathname === "/api/timestamps") {
      res.writeHead(200, { "content-type": "text/markdown; charset=utf-8" });
      res.end(readFileSync(timestampPath, "utf8"));
      return;
    }

    if (url.pathname === "/api/save" && req.method === "POST") {
      const body = JSON.parse(await readBody(req));
      const result = await saveVersion(body);
      sendJson(res, 200, result);
      return;
    }

    if (url.pathname === "/api/export" && req.method === "POST") {
      const body = JSON.parse(await readBody(req));
      const job = await startExportJob(body);
      sendJson(res, 202, publicJob(job));
      return;
    }

    if (url.pathname.startsWith("/api/export/") && req.method === "GET") {
      const id = url.pathname.replace("/api/export/", "");
      const job = exportJobs.get(id);
      if (!job) {
        sendJson(res, 404, { error: "Export job not found" });
        return;
      }
      sendJson(res, 200, publicJob(job));
      return;
    }

    if (url.pathname === "/video/playtest.mov") {
      serveFile(req, res, videoPath);
      return;
    }

    if (url.pathname.startsWith("/exports/")) {
      const filePath = resolve(exportDir, url.pathname.replace("/exports/", ""));
      if (!filePath.startsWith(exportDir)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      serveFile(req, res, filePath);
      return;
    }

    const staticPath = url.pathname === "/" ? join(publicDir, "index.html") : join(publicDir, url.pathname);
    const resolved = resolve(staticPath);
    if (!resolved.startsWith(publicDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    serveFile(req, res, resolved);
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(port, () => {
  console.log(`Speed ramp editor running at http://127.0.0.1:${port}`);
});
