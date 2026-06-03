const video = document.querySelector("#video");
const playPause = document.querySelector("#playPause");
const scrubber = document.querySelector("#scrubber");
const currentTime = document.querySelector("#currentTime");
const durationLabel = document.querySelector("#duration");
const normalizedCurrentTime = document.querySelector("#normalizedCurrentTime");
const normalizedDuration = document.querySelector("#normalizedDuration");
const previewRate = document.querySelector("#previewRate");
const timeline = document.querySelector("#timeline");
const rampLayer = document.querySelector("#rampLayer");
const playhead = document.querySelector("#playhead");
const stampList = document.querySelector("#stampList");
const stampCount = document.querySelector("#stampCount");
const speed = document.querySelector("#speed");
const speedValue = document.querySelector("#speedValue");
const speedLabel = document.querySelector("#speedLabel");
const controlScope = document.querySelector("#controlScope");
const easing = document.querySelector("#easing");
const easeIn = document.querySelector("#easeIn");
const easeOut = document.querySelector("#easeOut");
const exportVideo = document.querySelector("#exportVideo");
const exportStatus = document.querySelector("#exportStatus");
const exportProgressWrap = document.querySelector("#exportProgressWrap");
const exportProgress = document.querySelector("#exportProgress");
const exportProgressText = document.querySelector("#exportProgressText");
const saveVersion = document.querySelector("#saveVersion");
const resetRamps = document.querySelector("#resetRamps");
const videoMeta = document.querySelector("#videoMeta");

let info = { duration: 0 };
let sourceTimestamps = [];
let ramps = [];
let selectedRampId = null;
let playbackFrame = null;
let exportPollTimer = null;
let globalSettings = {
  speed: 8,
  easing: "sine",
  easeIn: 0.4,
  easeOut: 0.4
};

function formatTime(seconds) {
  const safe = Math.max(0, seconds || 0);
  const minutes = Math.floor(safe / 60);
  const rest = safe - minutes * 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}

function parseTime(value) {
  const [minutes, seconds] = value.trim().split(":").map(Number);
  return minutes * 60 + seconds;
}

function parseRange(value) {
  if (value.includes("-")) {
    const [start, end] = value.split("-");
    return { start: parseTime(start), end: parseTime(end) };
  }
  const start = parseTime(value);
  return { start, end: start + 0.25 };
}

function parseTimestamps(markdown) {
  return markdown
    .split("\n")
    .filter(line => /^\| \d/.test(line))
    .map((line, index) => {
      const cells = line.split("|").map(cell => cell.trim()).filter(Boolean);
      const range = parseRange(cells[0]);
      return {
        id: `stamp-${index}`,
        time: cells[0],
        start: range.start,
        end: range.end,
        status: cells[1],
        label: cells[2].replace(/\.$/, "")
      };
    });
}

function makeInitialRamps() {
  return sourceTimestamps
    .filter(item => item.status === "static" && item.end - item.start > 0.05)
    .map((item, index) => ({
      id: `ramp-${index}-${Date.now()}`,
      stampId: item.id,
      start: item.start,
      end: item.end,
      label: item.label,
      speed: globalSettings.speed,
      easing: globalSettings.easing,
      easeIn: globalSettings.easeIn,
      easeOut: globalSettings.easeOut
    }));
}

function pct(time) {
  if (!info.duration) return "0%";
  return `${(time / info.duration) * 100}%`;
}

function clampRamp(ramp) {
  ramp.start = Math.max(0, Math.min(info.duration - 0.1, ramp.start));
  ramp.end = Math.max(ramp.start + 0.1, Math.min(info.duration, ramp.end));
}

function rampNeighbors(id) {
  const sorted = [...ramps].sort((a, b) => a.start - b.start);
  const index = sorted.findIndex(ramp => ramp.id === id);
  return {
    previous: index > 0 ? sorted[index - 1] : null,
    next: index >= 0 && index < sorted.length - 1 ? sorted[index + 1] : null
  };
}

function clampRampToNeighbors(ramp) {
  const { previous, next } = rampNeighbors(ramp.id);
  const minStart = previous ? previous.end : 0;
  const maxEnd = next ? next.start : info.duration;
  const minLength = 0.1;
  const length = ramp.end - ramp.start;

  ramp.start = Math.max(minStart, Math.min(maxEnd - minLength, ramp.start));
  ramp.end = Math.max(ramp.start + minLength, Math.min(maxEnd, ramp.end));

  if (length > maxEnd - minStart) {
    ramp.start = minStart;
    ramp.end = maxEnd;
  }
}

function selectedRamp() {
  return ramps.find(ramp => ramp.id === selectedRampId) || null;
}

function rampAtTime(time) {
  return ramps.find(ramp => time >= ramp.start && time <= ramp.end) || null;
}

function rampSettings(ramp) {
  return {
    speed: Number(ramp?.speed ?? globalSettings.speed),
    easing: ramp?.easing || globalSettings.easing,
    easeIn: Number(ramp?.easeIn ?? globalSettings.easeIn),
    easeOut: Number(ramp?.easeOut ?? globalSettings.easeOut)
  };
}

function syncControlsFromSelection() {
  const ramp = selectedRamp();
  const settings = rampSettings(ramp);
  speed.value = String(settings.speed);
  easing.value = settings.easing;
  easeIn.value = String(settings.easeIn);
  easeOut.value = String(settings.easeOut);
  speedLabel.textContent = ramp ? "Ramp speed" : "Global speed";
  controlScope.textContent = ramp
    ? `Editing ramp: ${formatTime(ramp.start)}-${formatTime(ramp.end)}`
    : "Global defaults";
  speedValue.textContent = `${settings.speed.toFixed(Number.isInteger(settings.speed) ? 0 : 2)}x`;
}

function applyControlSettings() {
  const next = {
    speed: Math.min(100, Math.max(1, Number(speed.value))),
    easing: easing.value,
    easeIn: Number(easeIn.value) || 0,
    easeOut: Number(easeOut.value) || 0
  };
  const ramp = selectedRamp();
  if (ramp) {
    Object.assign(ramp, next);
  } else {
    globalSettings = next;
  }
  speedValue.textContent = `${next.speed.toFixed(Number.isInteger(next.speed) ? 0 : 2)}x`;
  updatePreviewSpeed();
  updateTransport();
  renderRamps();
  renderStamps();
}

function easingValue(kind, t) {
  const x = Math.min(1, Math.max(0, t));
  if (kind === "quad") return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
  if (kind === "cubic") return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  if (kind === "sine") return -(Math.cos(Math.PI * x) - 1) / 2;
  if (kind === "expo") {
    if (x === 0 || x === 1) return x;
    return x < 0.5 ? Math.pow(2, 20 * x - 10) / 2 : (2 - Math.pow(2, -20 * x + 10)) / 2;
  }
  return x;
}

function previewSpeedAt(time) {
  const ramp = ramps.find(item => time >= item.start && time <= item.end);
  if (!ramp) return 1;

  const settings = rampSettings(ramp);
  const targetSpeed = settings.speed;
  const rampDuration = ramp.end - ramp.start;
  const inDur = Math.min(settings.easeIn, rampDuration / 2);
  const outDur = Math.min(settings.easeOut, Math.max(0, (rampDuration - inDur) / 2));
  const outStart = ramp.end - outDur;

  if (inDur > 0 && time < ramp.start + inDur) {
    const progress = (time - ramp.start) / inDur;
    return 1 + (targetSpeed - 1) * easingValue(settings.easing, progress);
  }

  if (outDur > 0 && time > outStart) {
    const progress = 1 - (time - outStart) / outDur;
    return 1 + (targetSpeed - 1) * easingValue(settings.easing, progress);
  }

  return targetSpeed;
}

function rampExportSegments() {
  const cleanRamps = [...ramps]
    .map(ramp => ({
      ...ramp,
      start: Math.max(0, ramp.start),
      end: Math.min(info.duration, ramp.end)
    }))
    .filter(ramp => ramp.end - ramp.start > 0.05)
    .sort((a, b) => a.start - b.start);

  const segments = [];
  let cursor = 0;
  const push = (start, end, speed) => {
    if (end - start <= 0.0001) return;
    segments.push({ start, end, speed });
  };

  cleanRamps.forEach(ramp => {
    if (cursor < ramp.start) push(cursor, ramp.start, 1);

    const settings = rampSettings(ramp);
    const rampDuration = ramp.end - ramp.start;
    const inDur = Math.min(settings.easeIn, rampDuration / 2);
    const outDur = Math.min(settings.easeOut, Math.max(0, (rampDuration - inDur) / 2));
    const plateauStart = ramp.start + inDur;
    const plateauEnd = ramp.end - outDur;
    const steps = 10;

    for (let i = 0; i < steps; i++) {
      const start = ramp.start + (inDur * i) / steps;
      const end = ramp.start + (inDur * (i + 1)) / steps;
      const progress = (i + 0.5) / steps;
      push(start, end, 1 + (settings.speed - 1) * easingValue(settings.easing, progress));
    }

    if (plateauEnd > plateauStart) push(plateauStart, plateauEnd, settings.speed);

    for (let i = 0; i < steps; i++) {
      const start = plateauEnd + (outDur * i) / steps;
      const end = plateauEnd + (outDur * (i + 1)) / steps;
      const progress = 1 - (i + 0.5) / steps;
      push(start, end, 1 + (settings.speed - 1) * easingValue(settings.easing, progress));
    }

    cursor = ramp.end;
  });

  if (cursor < info.duration) push(cursor, info.duration, 1);
  return segments;
}

function normalizedTimeAt(sourceTime) {
  const target = Math.max(0, Math.min(info.duration || 0, sourceTime));
  let output = 0;
  for (const segment of rampExportSegments()) {
    if (target <= segment.start) break;
    const end = Math.min(target, segment.end);
    output += (end - segment.start) / segment.speed;
    if (target <= segment.end) break;
  }
  return output;
}

function normalizedDurationTotal() {
  return rampExportSegments().reduce((sum, segment) => sum + (segment.end - segment.start) / segment.speed, 0);
}

function updatePreviewSpeed() {
  const nextSpeed = Math.max(0.1, Math.min(16, previewSpeedAt(video.currentTime)));
  if (Math.abs(video.playbackRate - nextSpeed) > 0.01) {
    video.playbackRate = nextSpeed;
  }
}

function startPlaybackLoop() {
  cancelAnimationFrame(playbackFrame);
  const tick = () => {
    updatePreviewSpeed();
    updateTransport();
    if (!video.paused && !video.ended) {
      playbackFrame = requestAnimationFrame(tick);
    }
  };
  playbackFrame = requestAnimationFrame(tick);
}

function stopPlaybackLoop() {
  cancelAnimationFrame(playbackFrame);
  playbackFrame = null;
  video.playbackRate = 1;
  updateTransport();
}

function render() {
  syncControlsFromSelection();
  renderRamps();
  renderStamps();
  updatePreviewSpeed();
  updateTransport();
}

function renderRamps() {
  rampLayer.innerHTML = "";
  ramps.forEach(ramp => {
    const el = document.createElement("div");
    el.className = `ramp ${selectedRampId === ramp.id ? "selected" : ""}`;
    el.style.left = pct(ramp.start);
    el.style.width = `${((ramp.end - ramp.start) / info.duration) * 100}%`;
    el.dataset.id = ramp.id;
    const settings = rampSettings(ramp);
    const rampDuration = Math.max(0.1, ramp.end - ramp.start);
    const easeInPct = Math.min(50, (Math.min(settings.easeIn, rampDuration / 2) / rampDuration) * 100);
    const easeOutPct = Math.min(50, (Math.min(settings.easeOut, rampDuration / 2) / rampDuration) * 100);
    el.innerHTML = `
      <span class="ease-zone ease-in" style="width: ${easeInPct}%"></span>
      <span class="ease-zone ease-out" style="width: ${easeOutPct}%"></span>
      <span class="handle left" data-mode="resize-left"></span>
      <span class="ramp-label">${formatTime(ramp.start)}-${formatTime(ramp.end)} · ${settings.speed}x · ${settings.easing} · ${settings.easeIn}s/${settings.easeOut}s</span>
      <button class="ramp-delete" title="Delete ramp" data-delete="${ramp.id}">×</button>
      <span class="handle right" data-mode="resize-right"></span>
    `;
    rampLayer.appendChild(el);
  });
}

function renderStamps() {
  const rampStampIds = new Set(ramps.map(ramp => ramp.stampId));
  const visible = sourceTimestamps.filter(item => item.status !== "static" || rampStampIds.has(item.id));
  stampCount.textContent = String(visible.length);
  stampList.innerHTML = "";

  visible.forEach(item => {
    const ramp = ramps.find(entry => entry.stampId === item.id);
    const row = document.createElement("div");
    row.className = `stamp ${ramp && selectedRampId === ramp.id ? "active" : ""}`;
    row.dataset.start = String(item.start);
    row.dataset.rampId = ramp?.id || "";
    row.innerHTML = `
      <button type="button" class="stamp-jump" data-start="${item.start}" data-ramp-id="${ramp?.id || ""}">
        <span class="stamp-time">${formatTime(item.start)}</span>
        <span class="stamp-title">${item.status}: ${item.label}</span>
      </button>
      ${ramp ? `<button type="button" class="stamp-delete" data-delete="${ramp.id}" title="Delete ramp">×</button>` : "<span></span>"}
    `;
    const jumpToStamp = () => {
      seekTo(item.start);
      if (ramp) selectRamp(ramp.id);
    };
    row.addEventListener("click", jumpToStamp);
    row.querySelector(".stamp-jump").addEventListener("click", event => {
      event.stopPropagation();
      jumpToStamp();
    });
    row.querySelector(".stamp-delete")?.addEventListener("click", event => {
      event.stopPropagation();
      deleteRamp(ramp.id);
    });
    stampList.appendChild(row);
  });
}

function updateTransport() {
  const visibleRate = video.paused ? previewSpeedAt(video.currentTime) : video.playbackRate;
  currentTime.textContent = formatTime(video.currentTime);
  durationLabel.textContent = formatTime(info.duration || video.duration);
  normalizedCurrentTime.textContent = formatTime(normalizedTimeAt(video.currentTime));
  normalizedDuration.textContent = formatTime(normalizedDurationTotal());
  previewRate.textContent = `${visibleRate.toFixed(visibleRate >= 10 ? 0 : 1)}x`;
  scrubber.value = info.duration ? String((video.currentTime / info.duration) * 1000) : "0";
  playhead.style.left = pct(video.currentTime || 0);
  playPause.textContent = video.paused ? "▶" : "Ⅱ";
}

function selectRamp(id) {
  selectedRampId = id;
  render();
}

function clearRampSelection() {
  selectedRampId = null;
  render();
}

function deleteRamp(id) {
  ramps = ramps.filter(ramp => ramp.id !== id);
  if (selectedRampId === id) selectedRampId = null;
  render();
}

function seekTo(time) {
  video.currentTime = Math.max(0, Math.min(info.duration, time));
  updatePreviewSpeed();
  updateTransport();
}

function setExportProgress(progress, text) {
  const percent = Math.max(0, Math.min(100, Math.round(progress * 100)));
  exportProgressWrap.classList.remove("hidden");
  exportProgress.value = percent;
  exportProgressText.textContent = text || `${percent}%`;
}

function currentEditorState() {
  return {
    schema: "playtest-speed-ramp-editor.v1",
    video: info,
    currentTime: video.currentTime,
    selectedRampId,
    globalSettings,
    ramps,
    timestamps: sourceTimestamps
  };
}

async function pollExport(jobId) {
  const response = await fetch(`/api/export/${jobId}`);
  const job = await response.json();
  if (!response.ok) throw new Error(job.error || "Could not read export progress");

  setExportProgress(job.progress || 0);
  exportStatus.textContent = job.message || "Exporting...";

  if (job.status === "done") {
    clearInterval(exportPollTimer);
    exportPollTimer = null;
    setExportProgress(1, "100%");
    exportStatus.innerHTML = `Exported <a class="link link-info" href="${job.url}" target="_blank">video</a> · ${job.segments} slices · ${formatTime(job.outputDuration)}`;
    exportVideo.disabled = false;
    return true;
  }

  if (job.status === "error") {
    clearInterval(exportPollTimer);
    exportPollTimer = null;
    exportStatus.textContent = job.error || "Export failed";
    exportProgress.classList.add("progress-error");
    exportVideo.disabled = false;
    return true;
  }

  return false;
}

function timelineTime(clientX) {
  if (!info.duration) return 0;
  const rect = timeline.getBoundingClientRect();
  const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
  return (x / rect.width) * info.duration;
}

function installTimelineDrag() {
  let drag = null;

  rampLayer.addEventListener("pointerdown", event => {
    const rampEl = event.target.closest(".ramp");
    if (!rampEl) return;
    const id = rampEl.dataset.id;
    const ramp = ramps.find(entry => entry.id === id);
    if (!ramp) return;

    const deleteButton = event.target.closest("[data-delete]");
    if (deleteButton) {
      deleteRamp(deleteButton.dataset.delete);
      return;
    }

    event.preventDefault();
    drag = {
      id,
      mode: event.target.dataset.mode || "move",
      startX: event.clientX,
      startY: event.clientY,
      wasSelected: selectedRampId === id,
      moved: false,
      originalStart: ramp.start,
      originalEnd: ramp.end
    };
    if (!drag.wasSelected) selectRamp(id);
    rampEl.setPointerCapture(event.pointerId);
  });

  rampLayer.addEventListener("pointermove", event => {
    if (!drag) return;
    const ramp = ramps.find(entry => entry.id === drag.id);
    if (!ramp) return;
    const rect = timeline.getBoundingClientRect();
    const delta = (event.clientX - drag.startX) / rect.width * info.duration;
    if (Math.abs(event.clientX - drag.startX) > 3 || Math.abs(event.clientY - drag.startY) > 3) {
      drag.moved = true;
    }

    if (drag.mode === "resize-left") {
      ramp.start = Math.min(drag.originalEnd - 0.1, drag.originalStart + delta);
    } else if (drag.mode === "resize-right") {
      ramp.end = Math.max(drag.originalStart + 0.1, drag.originalEnd + delta);
    } else {
      const length = drag.originalEnd - drag.originalStart;
      const { previous, next } = rampNeighbors(ramp.id);
      const minStart = previous ? previous.end : 0;
      const maxStart = (next ? next.start : info.duration) - length;
      ramp.start = drag.originalStart + delta;
      ramp.start = Math.max(minStart, Math.min(maxStart, ramp.start));
      ramp.end = ramp.start + length;
    }

    clampRamp(ramp);
    clampRampToNeighbors(ramp);
    renderRamps();
  });

  window.addEventListener("pointerup", () => {
    if (drag && !drag.moved && drag.wasSelected && drag.mode === "move") {
      selectedRampId = null;
    }
    drag = null;
    render();
  });

  timeline.addEventListener("pointerdown", event => {
    if (event.target.closest(".ramp")) return;
    const time = timelineTime(event.clientX);
    const ramp = rampAtTime(time);
    seekTo(time);
    if (ramp && selectedRampId !== ramp.id) selectRamp(ramp.id);
    else clearRampSelection();
  });
}

document.addEventListener("pointerdown", event => {
  if (!selectedRampId) return;
  if (event.target.closest(".ramp, .stamp, .controls-grid, .timeline")) return;
  clearRampSelection();
});

async function load() {
  const [infoResponse, timestampResponse] = await Promise.all([
    fetch("/api/info"),
    fetch("/api/timestamps")
  ]);
  info = await infoResponse.json();
  sourceTimestamps = parseTimestamps(await timestampResponse.text());
  ramps = makeInitialRamps();
  videoMeta.textContent = info.missing
    ? info.message
    : `${info.file} · ${info.width}×${info.height} · ${formatTime(info.duration)} · ${info.hasAudio ? "audio" : "no audio"}`;
  if (info.missing) {
    exportStatus.textContent = "Add playtest.mov to enable preview and export.";
    exportVideo.disabled = true;
  }
  scrubber.max = "1000";
  render();
}

playPause.addEventListener("click", () => {
  if (video.paused) {
    updatePreviewSpeed();
    video.play();
  } else {
    video.pause();
  }
});

video.addEventListener("timeupdate", updateTransport);
video.addEventListener("loadedmetadata", updateTransport);
video.addEventListener("ratechange", updateTransport);
video.addEventListener("seeking", updateTransport);
video.addEventListener("seeked", () => {
  updatePreviewSpeed();
  updateTransport();
});
video.addEventListener("play", startPlaybackLoop);
video.addEventListener("pause", stopPlaybackLoop);
video.addEventListener("ended", stopPlaybackLoop);

scrubber.addEventListener("input", () => {
  seekTo((Number(scrubber.value) / 1000) * info.duration);
});

speed.addEventListener("input", () => {
  applyControlSettings();
});

easing.addEventListener("change", applyControlSettings);
easeIn.addEventListener("input", applyControlSettings);
easeOut.addEventListener("input", applyControlSettings);

resetRamps.addEventListener("click", () => {
  ramps = makeInitialRamps();
  selectedRampId = null;
  render();
});

saveVersion.addEventListener("click", async () => {
  saveVersion.disabled = true;
  exportStatus.textContent = "Saving version...";
  try {
    const response = await fetch("/api/save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(currentEditorState())
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Save failed");
    exportStatus.textContent = `Saved ${result.fileName}`;
  } catch (error) {
    exportStatus.textContent = error.message;
  } finally {
    saveVersion.disabled = false;
  }
});

exportVideo.addEventListener("click", async () => {
  exportVideo.disabled = true;
  clearInterval(exportPollTimer);
  exportStatus.textContent = "Starting export...";
  exportProgress.classList.remove("progress-error");
  setExportProgress(0, "0%");
  try {
    const response = await fetch("/api/export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ramps,
        globalSpeed: globalSettings.speed,
        easing: globalSettings.easing,
        easeIn: globalSettings.easeIn,
        easeOut: globalSettings.easeOut
      })
    });
    const job = await response.json();
    if (!response.ok) throw new Error(job.error || "Export failed");
    exportStatus.textContent = job.message || "Exporting...";
    const finished = await pollExport(job.id);
    if (finished) return;
    exportPollTimer = setInterval(() => {
      pollExport(job.id).catch(error => {
        clearInterval(exportPollTimer);
        exportPollTimer = null;
        exportStatus.textContent = error.message;
        exportProgress.classList.add("progress-error");
        exportVideo.disabled = false;
      });
    }, 500);
  } catch (error) {
    exportStatus.textContent = error.message;
    exportProgress.classList.add("progress-error");
    exportVideo.disabled = false;
  }
});

installTimelineDrag();
load().catch(error => {
  exportStatus.textContent = error.message;
});
