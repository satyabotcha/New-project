const state = {
  mode: "watch",
  subtitles: [],
  activeIndex: -1,
  videoUrl: null,
  rafId: null,
};

const elements = {
  body: document.body,
  video: document.getElementById("video"),
  videoInput: document.getElementById("videoInput"),
  subtitleInput: document.getElementById("subtitleInput"),
  dropZone: document.getElementById("dropZone"),
  subtitleOverlay: document.getElementById("subtitleOverlay"),
  overlayToggle: document.getElementById("overlayToggle"),
  scriptList: document.getElementById("scriptList"),
  movieStatus: document.getElementById("movieStatus"),
  subtitleStatus: document.getElementById("subtitleStatus"),
  playPauseButton: document.getElementById("playPauseButton"),
  replayLineButton: document.getElementById("replayLineButton"),
  prevLineButton: document.getElementById("prevLineButton"),
  nextLineButton: document.getElementById("nextLineButton"),
  speedSelect: document.getElementById("speedSelect"),
  watchModeButton: document.getElementById("watchModeButton"),
  practiceModeButton: document.getElementById("practiceModeButton"),
};

function parseTimestamp(raw) {
  const normalized = raw.trim().replace(",", ".");
  const parts = normalized.split(":").map(Number);

  if (parts.some(Number.isNaN)) {
    return null;
  }

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    [hours, minutes, seconds] = parts;
  } else if (parts.length === 2) {
    [minutes, seconds] = parts;
  } else {
    return null;
  }

  return hours * 3600 + minutes * 60 + seconds;
}

function stripWebVttHeader(text) {
  return text.replace(/^\uFEFF?WEBVTT[^\n]*\n+/i, "");
}

function cleanSubtitleText(text) {
  return text
    .replace(/<[^>]+>/g, "")
    .replace(/\{\\[^}]+\}/g, "")
    .replace(/\r/g, "")
    .trim();
}

function parseSubtitles(sourceText) {
  const text = stripWebVttHeader(sourceText).trim();
  const blocks = text.split(/\n\s*\n/);
  const cues = [];

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trimEnd())
      .filter(Boolean);

    if (!lines.length) {
      continue;
    }

    let timeLineIndex = 0;
    if (!lines[0].includes("-->") && lines[1]?.includes("-->")) {
      timeLineIndex = 1;
    }

    const timeLine = lines[timeLineIndex];
    if (!timeLine || !timeLine.includes("-->")) {
      continue;
    }

    const [startRaw, endRaw] = timeLine.split("-->").map((part) => part.trim().split(" ")[0]);
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    const textLines = lines.slice(timeLineIndex + 1);
    const cueText = cleanSubtitleText(textLines.join("\n"));

    if (start === null || end === null || !cueText) {
      continue;
    }

    cues.push({
      id: cues.length,
      start,
      end,
      text: cueText,
    });
  }

  return cues;
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${minutes}:${String(secs).padStart(2, "0")}`;
}

function setMode(mode) {
  state.mode = mode;
  const isWatch = mode === "watch";
  elements.body.classList.toggle("watch-mode", isWatch);
  elements.watchModeButton.classList.toggle("active", isWatch);
  elements.practiceModeButton.classList.toggle("active", !isWatch);
}

function setVideoFile(file) {
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
  }

  state.videoUrl = URL.createObjectURL(file);
  elements.video.src = state.videoUrl;
  elements.movieStatus.textContent = `Movie: ${file.name}`;
  elements.playPauseButton.textContent = "Play";
}

function setSubtitleFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      state.subtitles = parseSubtitles(String(reader.result || ""));
      state.activeIndex = -1;
      elements.subtitleStatus.textContent = state.subtitles.length
        ? `Subtitles: ${file.name} (${state.subtitles.length} lines)`
        : `Subtitles: ${file.name} (no valid lines found)`;
      renderScriptList();
      syncFromPlayback();
    } catch (error) {
      state.subtitles = [];
      state.activeIndex = -1;
      elements.subtitleStatus.textContent = `Subtitles: failed to parse ${file.name}`;
      renderScriptList("Subtitle parsing failed.");
      console.error(error);
    }
  };
  reader.readAsText(file);
}

function renderScriptList(emptyMessage) {
  elements.scriptList.innerHTML = "";

  if (!state.subtitles.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.innerHTML = `<p>${emptyMessage || "Load subtitles to view the synced script."}</p>`;
    elements.scriptList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();

  state.subtitles.forEach((cue, index) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "script-line";
    item.dataset.index = String(index);
    item.innerHTML = `
      <span class="script-time">${formatTime(cue.start)} - ${formatTime(cue.end)}</span>
      <span class="script-text"></span>
    `;
    item.querySelector(".script-text").textContent = cue.text;
    item.addEventListener("click", () => seekToCue(index));
    fragment.append(item);
  });

  elements.scriptList.append(fragment);
  updateScriptHighlight();
}

function getActiveSubtitleIndex(time) {
  for (let index = 0; index < state.subtitles.length; index += 1) {
    const cue = state.subtitles[index];
    if (time >= cue.start && time <= cue.end) {
      return index;
    }
    if (time < cue.start) {
      return index === 0 ? -1 : index - 1;
    }
  }

  return state.subtitles.length ? state.subtitles.length - 1 : -1;
}

function updateScriptHighlight() {
  const items = elements.scriptList.querySelectorAll(".script-line");
  items.forEach((item) => {
    const index = Number(item.dataset.index);
    const offset = Math.abs(index - state.activeIndex);
    item.classList.toggle("active", index === state.activeIndex);
    item.classList.toggle("nearby", index !== state.activeIndex && offset <= 2);
  });

  const active = elements.scriptList.querySelector(".script-line.active");
  if (active) {
    active.scrollIntoView({ block: "center", behavior: "smooth" });
  }
}

function updateSubtitleOverlay() {
  const cue = state.subtitles[state.activeIndex];
  const shouldShow = Boolean(cue && elements.overlayToggle.checked);
  elements.subtitleOverlay.textContent = shouldShow ? cue.text : "";
  elements.subtitleOverlay.classList.toggle("visible", shouldShow);
}

function syncFromPlayback() {
  const nextIndex = getActiveSubtitleIndex(elements.video.currentTime);
  if (nextIndex !== state.activeIndex) {
    state.activeIndex = nextIndex;
    updateScriptHighlight();
    updateSubtitleOverlay();
  } else {
    updateSubtitleOverlay();
  }
}

function tickPlaybackSync() {
  syncFromPlayback();
  if (!elements.video.paused && !elements.video.ended) {
    state.rafId = requestAnimationFrame(tickPlaybackSync);
  } else {
    state.rafId = null;
  }
}

function ensurePlaybackSyncLoop() {
  if (state.rafId === null) {
    state.rafId = requestAnimationFrame(tickPlaybackSync);
  }
}

function seekToCue(index) {
  const cue = state.subtitles[index];
  if (!cue) {
    return;
  }

  elements.video.currentTime = cue.start;
  syncFromPlayback();
  elements.video.play().catch(() => {});
}

function replayCurrentCue() {
  const cue = state.subtitles[state.activeIndex];
  if (!cue) {
    elements.video.currentTime = Math.max(0, elements.video.currentTime - 3);
    elements.video.play().catch(() => {});
    return;
  }

  elements.video.currentTime = cue.start;
  elements.video.play().catch(() => {});
}

function moveCue(delta) {
  if (!state.subtitles.length) {
    return;
  }

  const fallbackIndex = state.activeIndex === -1 ? 0 : state.activeIndex;
  const nextIndex = Math.min(state.subtitles.length - 1, Math.max(0, fallbackIndex + delta));
  seekToCue(nextIndex);
}

function handleDroppedFiles(files) {
  const list = Array.from(files);
  const videoFile = list.find((file) => file.type.startsWith("video/"));
  const subtitleFile = list.find((file) => /\.(srt|vtt)$/i.test(file.name));

  if (videoFile) {
    setVideoFile(videoFile);
  }

  if (subtitleFile) {
    setSubtitleFile(subtitleFile);
  }
}

elements.videoInput.addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) {
    setVideoFile(file);
  }
});

elements.subtitleInput.addEventListener("change", (event) => {
  const [file] = event.target.files;
  if (file) {
    setSubtitleFile(file);
  }
});

elements.dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  elements.dropZone.classList.add("drag-over");
});

elements.dropZone.addEventListener("dragleave", () => {
  elements.dropZone.classList.remove("drag-over");
});

elements.dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  elements.dropZone.classList.remove("drag-over");
  handleDroppedFiles(event.dataTransfer.files);
});

elements.playPauseButton.addEventListener("click", () => {
  if (elements.video.paused) {
    elements.video.play().catch(() => {});
  } else {
    elements.video.pause();
  }
});

elements.replayLineButton.addEventListener("click", replayCurrentCue);
elements.prevLineButton.addEventListener("click", () => moveCue(-1));
elements.nextLineButton.addEventListener("click", () => moveCue(1));

elements.speedSelect.addEventListener("change", (event) => {
  elements.video.playbackRate = Number(event.target.value);
});

elements.overlayToggle.addEventListener("change", updateSubtitleOverlay);
elements.watchModeButton.addEventListener("click", () => setMode("watch"));
elements.practiceModeButton.addEventListener("click", () => setMode("practice"));

elements.video.addEventListener("play", () => {
  elements.playPauseButton.textContent = "Pause";
  ensurePlaybackSyncLoop();
});

elements.video.addEventListener("pause", () => {
  elements.playPauseButton.textContent = "Play";
  syncFromPlayback();
});

elements.video.addEventListener("timeupdate", syncFromPlayback);
elements.video.addEventListener("seeked", syncFromPlayback);
elements.video.addEventListener("loadedmetadata", syncFromPlayback);
elements.video.addEventListener("ended", () => {
  elements.playPauseButton.textContent = "Play";
});

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) {
    return;
  }

  if (event.code === "Space") {
    event.preventDefault();
    if (elements.video.paused) {
      elements.video.play().catch(() => {});
    } else {
      elements.video.pause();
    }
  } else if (event.code === "ArrowLeft") {
    event.preventDefault();
    moveCue(-1);
  } else if (event.code === "ArrowRight") {
    event.preventDefault();
    moveCue(1);
  } else if (event.key.toLowerCase() === "r") {
    event.preventDefault();
    replayCurrentCue();
  } else if (event.key === "1") {
    elements.speedSelect.value = "0.75";
    elements.video.playbackRate = 0.75;
  } else if (event.key === "2") {
    elements.speedSelect.value = "0.85";
    elements.video.playbackRate = 0.85;
  } else if (event.key === "3") {
    elements.speedSelect.value = "1";
    elements.video.playbackRate = 1;
  } else if (event.key === "Tab") {
    event.preventDefault();
    setMode(state.mode === "watch" ? "practice" : "watch");
  }
});

setMode("watch");
renderScriptList();
