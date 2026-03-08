const state = {
  mode: "watch",
  teacherMode: false,
  subtitles: [],
  practiceUnits: [],
  activeIndex: -1,
  activePracticeIndex: -1,
  videoUrl: null,
  rafId: null,
  students: [],
  lineAssignments: {},
  practiceHoldCueIndex: -1,
};

const studentPalette = [
  { color: "#ff8c5a", surface: "rgba(255, 140, 90, 0.2)", text: "#ffece1" },
  { color: "#73d0ff", surface: "rgba(115, 208, 255, 0.2)", text: "#e9f8ff" },
  { color: "#ff66a3", surface: "rgba(255, 102, 163, 0.2)", text: "#ffe8f1" },
  { color: "#9ae66e", surface: "rgba(154, 230, 110, 0.2)", text: "#f2ffe8" },
  { color: "#ffd15c", surface: "rgba(255, 209, 92, 0.2)", text: "#fff7df" },
  { color: "#b499ff", surface: "rgba(180, 153, 255, 0.2)", text: "#f3edff" },
];

const elements = {
  body: document.body,
  video: document.getElementById("video"),
  videoFrame: document.getElementById("videoFrame"),
  videoInput: document.getElementById("videoInput"),
  subtitleInput: document.getElementById("subtitleInput"),
  dropZone: document.getElementById("dropZone"),
  subtitleOverlay: document.getElementById("subtitleOverlay"),
  overlayToggle: document.getElementById("overlayToggle"),
  movieStatus: document.getElementById("movieStatus"),
  subtitleStatus: document.getElementById("subtitleStatus"),
  playPauseButton: document.getElementById("playPauseButton"),
  replayLineButton: document.getElementById("replayLineButton"),
  prevLineButton: document.getElementById("prevLineButton"),
  nextLineButton: document.getElementById("nextLineButton"),
  speedSelect: document.getElementById("speedSelect"),
  fullscreenButton: document.getElementById("fullscreenButton"),
  watchModeButton: document.getElementById("watchModeButton"),
  practiceModeButton: document.getElementById("practiceModeButton"),
  practiceShadowButton: document.getElementById("practiceShadowButton"),
  teacherModeButton: document.getElementById("teacherModeButton"),
  teacherPanel: document.getElementById("teacherPanel"),
  studentNameInput: document.getElementById("studentNameInput"),
  addStudentButton: document.getElementById("addStudentButton"),
  studentList: document.getElementById("studentList"),
  practiceCard: document.getElementById("practiceCard"),
  studentBadge: document.getElementById("studentBadge"),
  practiceLine: document.getElementById("practiceLine"),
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

function stripParentheticalText(text) {
  return text
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\s+/g, " ")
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

function hasSentenceEnding(text) {
  return /[.!?]["')\]]*$/.test(text.trim());
}

function formatPracticeSentence(text) {
  const trimmed = stripParentheticalText(text);
  if (!trimmed) {
    return "";
  }

  return hasSentenceEnding(trimmed) ? trimmed : `${trimmed}.`;
}

function buildPracticeUnits(cues) {
  const units = [];
  let buffer = [];

  function flushBuffer() {
    if (!buffer.length) {
      return;
    }

    const text = buffer.map((cue) => cue.text).join(" ").replace(/\s+/g, " ").trim();
    const practiceText = formatPracticeSentence(text);
    if (!practiceText) {
      buffer = [];
      return;
    }

    units.push({
      id: units.length,
      start: buffer[0].start,
      end: buffer[buffer.length - 1].end,
      text: practiceText,
    });
    buffer = [];
  }

  cues.forEach((cue, index) => {
    buffer.push(cue);
    const isLastCue = index === cues.length - 1;
    if (hasSentenceEnding(cue.text) || isLastCue) {
      flushBuffer();
    }
  });

  return units;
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
  const isShadow = mode === "watch";
  elements.body.classList.toggle("watch-mode", isShadow);
  elements.body.classList.toggle("practice-mode", !isShadow);
  elements.watchModeButton.classList.toggle("active", isShadow);
  elements.practiceModeButton.classList.toggle("active", !isShadow);
  elements.practiceShadowButton.classList.toggle("active", isShadow);
  if (isShadow) {
    setTeacherMode(false);
    state.practiceHoldCueIndex = -1;
  } else {
    syncPracticeHold();
  }
  elements.video.volume = isShadow ? 1 : 0.35;
  updateSubtitleOverlay();
}

function setTeacherMode(enabled) {
  state.teacherMode = enabled;
  elements.body.classList.toggle("teacher-mode", enabled);
  elements.teacherModeButton.classList.toggle("active", enabled);
}

function setVideoFile(file) {
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
  }

  state.videoUrl = URL.createObjectURL(file);
  elements.video.src = state.videoUrl;
  elements.movieStatus.textContent = `Movie: ${file.name}`;
  elements.playPauseButton.textContent = "Play";
  state.activePracticeIndex = -1;
  state.practiceHoldCueIndex = -1;
}

function togglePlayback() {
  if (elements.video.paused) {
    elements.video.play().catch(() => {});
  } else {
    elements.video.pause();
  }
}

function setSubtitleFile(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      state.subtitles = parseSubtitles(String(reader.result || ""));
      state.practiceUnits = buildPracticeUnits(state.subtitles);
      state.activeIndex = -1;
      state.activePracticeIndex = -1;
      state.lineAssignments = {};
      state.practiceHoldCueIndex = -1;
      elements.subtitleStatus.textContent = state.subtitles.length
        ? `Subtitles: ${file.name} (${state.subtitles.length} lines)`
        : `Subtitles: ${file.name} (no valid lines found)`;
      renderStudentList();
      rebuildLineAssignments();
      syncFromPlayback();
    } catch (error) {
      state.subtitles = [];
      state.practiceUnits = [];
      state.activeIndex = -1;
      state.activePracticeIndex = -1;
      elements.subtitleStatus.textContent = `Subtitles: failed to parse ${file.name}`;
      updatePracticePanel("No active line", "Subtitle parsing failed.");
      console.error(error);
    }
  };
  reader.readAsText(file);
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

function getActivePracticeIndex(time) {
  for (let index = 0; index < state.practiceUnits.length; index += 1) {
    const unit = state.practiceUnits[index];
    if (time >= unit.start && time <= unit.end) {
      return index;
    }
    if (time < unit.start) {
      return index === 0 ? -1 : index - 1;
    }
  }

  return state.practiceUnits.length ? state.practiceUnits.length - 1 : -1;
}

function updatePracticePanel(timeLabel, lineText) {
  elements.practiceLine.textContent = lineText;
}

function syncPracticeHold() {
  if (state.mode !== "practice" || state.activePracticeIndex < 0) {
    return;
  }

  state.practiceHoldCueIndex = state.activePracticeIndex;
}

function stepPracticeHold() {
  if (state.mode !== "practice" || state.activePracticeIndex < 0) {
    return;
  }

  const cue = state.practiceUnits[state.activePracticeIndex];
  if (!cue || state.practiceHoldCueIndex !== state.activePracticeIndex) {
    return;
  }

  if (elements.video.currentTime < cue.end - 0.04) {
    return;
  }

  state.practiceHoldCueIndex = -1;
  elements.video.pause();
}

function getStudentById(studentId) {
  return state.students.find((student) => student.id === studentId) || null;
}

function getAssignmentForCue(index) {
  if (index < 0) {
    return null;
  }

  const studentId = state.lineAssignments[index];
  return getStudentById(studentId);
}

function applyStudentTheme(student) {
  if (!student) {
    elements.practiceCard.style.setProperty("--student-surface", "rgba(255, 255, 255, 0.14)");
    elements.practiceCard.style.setProperty("--student-text", "#ffffff");
    elements.practiceCard.style.setProperty("--student-accent", "#ffffff");
    return;
  }

  elements.studentBadge.style.setProperty("--student-surface", student.palette.surface);
  elements.studentBadge.style.setProperty("--student-text", student.palette.text);
  elements.practiceCard.style.setProperty("--student-accent", student.palette.color);
}

function updateStudentBadge() {
  const student = getAssignmentForCue(state.activePracticeIndex);
  if (!student) {
    elements.studentBadge.textContent = "";
    elements.studentBadge.classList.add("hidden");
    applyStudentTheme(null);
    return;
  }

  elements.studentBadge.textContent = student.name;
  elements.studentBadge.classList.remove("hidden");
  applyStudentTheme(student);
}

function renderStudentList() {
  elements.studentList.innerHTML = "";

  if (!state.students.length) {
    const empty = document.createElement("p");
    empty.className = "teacher-empty";
    empty.textContent = "No students yet.";
    elements.studentList.append(empty);
    return;
  }

  const fragment = document.createDocumentFragment();

  state.students.forEach((student) => {
    const item = document.createElement("div");
    item.className = "student-chip active";
    item.style.setProperty("--student-color", student.palette.color);
    item.innerHTML = `
      <span class="student-dot"></span>
      <span class="student-chip-name">${student.name}</span>
      <button class="student-chip-action" type="button" data-action="edit">Edit</button>
      <button class="student-chip-action danger" type="button" data-action="delete">Delete</button>
    `;

    item.querySelector('[data-action="edit"]').addEventListener("click", () => {
      renameStudent(student.id);
    });
    item.querySelector('[data-action="delete"]').addEventListener("click", () => {
      deleteStudent(student.id);
    });
    fragment.append(item);
  });

  elements.studentList.append(fragment);
}

function rebuildLineAssignments() {
  state.lineAssignments = {};

  if (!state.students.length || !state.practiceUnits.length) {
    updateStudentBadge();
    return;
  }

  state.practiceUnits.forEach((cue, index) => {
    const student = state.students[index % state.students.length];
    state.lineAssignments[index] = student.id;
  });

  updateStudentBadge();
}

function addStudent() {
  const name = elements.studentNameInput.value.trim();
  if (!name) {
    return;
  }

  const palette = studentPalette[state.students.length % studentPalette.length];
  const student = {
    id: `student-${Date.now()}-${state.students.length}`,
    name,
    palette,
  };

  state.students.push(student);
  elements.studentNameInput.value = "";
  renderStudentList();
  rebuildLineAssignments();
}

function renameStudent(studentId) {
  const student = getStudentById(studentId);
  if (!student) {
    return;
  }

  const nextName = window.prompt("Rename student", student.name)?.trim();
  if (!nextName) {
    return;
  }

  student.name = nextName.slice(0, 24);
  renderStudentList();
  updateStudentBadge();
}

function deleteStudent(studentId) {
  state.students = state.students.filter((student) => student.id !== studentId);
  renderStudentList();
  rebuildLineAssignments();
}

function updateSubtitleOverlay() {
  const cue = state.subtitles[state.activeIndex];
  const shouldShow = Boolean(cue && elements.overlayToggle.checked && state.mode === "watch");
  elements.subtitleOverlay.textContent = shouldShow ? cue.text : "";
  elements.subtitleOverlay.classList.toggle("visible", shouldShow);
}

function syncFromPlayback() {
  const nextSubtitleIndex = getActiveSubtitleIndex(elements.video.currentTime);
  const nextPracticeIndex = getActivePracticeIndex(elements.video.currentTime);
  const subtitleCue = state.subtitles[nextSubtitleIndex];
  const practiceCue = state.practiceUnits[nextPracticeIndex];

  if (nextSubtitleIndex !== state.activeIndex) {
    state.activeIndex = nextSubtitleIndex;
  }

  if (nextPracticeIndex !== state.activePracticeIndex) {
    state.activePracticeIndex = nextPracticeIndex;
    syncPracticeHold();
  }

  if (practiceCue) {
    updatePracticePanel(`${formatTime(practiceCue.start)} - ${formatTime(practiceCue.end)}`, practiceCue.text);
  } else if (state.practiceUnits.length) {
    updatePracticePanel("Waiting for next line", "The next subtitle line will appear here when it starts.");
  } else {
    updatePracticePanel("No active line", "Load subtitles, switch to Practice Mode, and the current line will appear here.");
  }

  updateStudentBadge();
  updateSubtitleOverlay();
}

function tickPlaybackSync() {
  syncFromPlayback();
  stepPracticeHold();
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
  const source = state.mode === "practice" ? state.practiceUnits : state.subtitles;
  const cue = source[index];
  if (!cue) {
    return;
  }

  state.practiceHoldCueIndex = state.mode === "practice" ? index : -1;
  elements.video.currentTime = cue.start;
  syncFromPlayback();
  elements.video.play().catch(() => {});
}

function replayCurrentCue() {
  const index = state.mode === "practice" ? state.activePracticeIndex : state.activeIndex;
  const source = state.mode === "practice" ? state.practiceUnits : state.subtitles;
  const cue = source[index];
  if (!cue) {
    elements.video.currentTime = Math.max(0, elements.video.currentTime - 3);
    elements.video.play().catch(() => {});
    return;
  }

  state.practiceHoldCueIndex = state.mode === "practice" ? index : -1;
  elements.video.currentTime = cue.start;
  elements.video.play().catch(() => {});
}

function moveCue(delta) {
  const source = state.mode === "practice" ? state.practiceUnits : state.subtitles;
  if (!source.length) {
    return;
  }

  const currentIndex = state.mode === "practice" ? state.activePracticeIndex : state.activeIndex;
  const fallbackIndex = currentIndex === -1 ? 0 : currentIndex;
  const nextIndex = Math.min(source.length - 1, Math.max(0, fallbackIndex + delta));
  seekToCue(nextIndex);
}

async function toggleFullscreen() {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }

  await elements.videoFrame.requestFullscreen();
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
  togglePlayback();
});

elements.replayLineButton.addEventListener("click", replayCurrentCue);
elements.prevLineButton.addEventListener("click", () => moveCue(-1));
elements.nextLineButton.addEventListener("click", () => moveCue(1));

elements.speedSelect.addEventListener("change", (event) => {
  elements.video.playbackRate = Number(event.target.value);
});

elements.overlayToggle.addEventListener("change", updateSubtitleOverlay);
elements.fullscreenButton.addEventListener("click", () => {
  toggleFullscreen().catch(() => {});
});
elements.watchModeButton.addEventListener("click", () => setMode("watch"));
elements.practiceModeButton.addEventListener("click", () => setMode("practice"));
elements.practiceShadowButton.addEventListener("click", () => setMode("watch"));
elements.teacherModeButton.addEventListener("click", () => {
  setTeacherMode(!state.teacherMode);
});
elements.addStudentButton.addEventListener("click", addStudent);
elements.studentNameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    addStudent();
  }
});

elements.video.addEventListener("play", () => {
  elements.playPauseButton.textContent = "Play / Pause";
  ensurePlaybackSyncLoop();
});

elements.video.addEventListener("click", () => {
  togglePlayback();
});

elements.video.addEventListener("pause", () => {
  elements.playPauseButton.textContent = "Play / Pause";
  syncFromPlayback();
});

elements.video.addEventListener("timeupdate", syncFromPlayback);
elements.video.addEventListener("seeked", syncFromPlayback);
elements.video.addEventListener("loadedmetadata", syncFromPlayback);
elements.video.addEventListener("ended", () => {
  elements.playPauseButton.textContent = "Play / Pause";
});

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLButtonElement
  ) {
    return;
  }

  if (event.code === "Space") {
    event.preventDefault();
    togglePlayback();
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
  } else if (event.key.toLowerCase() === "f") {
    event.preventDefault();
    toggleFullscreen().catch(() => {});
  } else if (event.key === "Tab") {
    event.preventDefault();
    setMode(state.mode === "watch" ? "practice" : "watch");
  }
}, true);

setMode("watch");
renderStudentList();
updatePracticePanel("No active line", "Load subtitles, switch to Practice Mode, and the current line will appear here.");
