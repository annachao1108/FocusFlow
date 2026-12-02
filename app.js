"use strict";

const taskForm = document.querySelector("#task-form");
const taskInput = document.querySelector("#task-input");
const taskList = document.querySelector("#task-list");
const emptyState = document.querySelector("#empty-state");
const formError = document.querySelector("#form-error");
const totalCount = document.querySelector("#total-count");
const remainingCount = document.querySelector("#remaining-count");
const focusTaskSelect = document.querySelector("#focus-task");
const testModeInput = document.querySelector("#test-mode");
const timerDisplay = document.querySelector("#timer-display");
const timerStatus = document.querySelector("#timer-status");
const timerStartButton = document.querySelector("#timer-start");
const timerPauseButton = document.querySelector("#timer-pause");
const timerResetButton = document.querySelector("#timer-reset");
const storageWarning = document.querySelector("#storage-warning");
const recordList = document.querySelector("#record-list");
const recordEmptyState = document.querySelector("#record-empty");
const todayCount = document.querySelector("#today-count");
const todayMinutes = document.querySelector("#today-minutes");
const reportDateInput = document.querySelector("#report-date");
const reportCount = document.querySelector("#report-count");
const reportMinutes = document.querySelector("#report-minutes");
const reportTaskList = document.querySelector("#report-task-list");
const reportEmptyState = document.querySelector("#report-empty");

let tasks = [];
let nextTaskId = 1;
const defaultDurationMs = 25 * 60 * 1000;
const testDurationMs = 10 * 1000;
const tasksStorageKey = "focusflow.tasks";
const recordsStorageKey = "focusflow.focusRecords";
const blockedStorageKeys = new Set();
const storageWarnings = new Set();
let focusRecords = [];
let timerState = "idle";
let remainingMs = defaultDurationMs;
let deadline = null;
let timerIntervalId = null;
let lockedTaskId = null;
let sessionTaskId = null;
let sessionTaskName = "";
let sessionDurationSeconds = 0;
let sessionTestMode = false;
let sessionRecordWritten = false;
let sessionStartedAt = null;
let sessionFocusedMs = 0;
let activeSegmentStartedAt = null;

function reportStorageIssue(message) {
  storageWarnings.add(message);
  storageWarning.textContent = Array.from(storageWarnings).join(" ");
  storageWarning.hidden = false;
}

function isValidTasks(value) {
  if (!Array.isArray(value)) {
    return false;
  }

  const taskIds = new Set();
  return value.every((task) => {
    if (
      !task ||
      !Number.isInteger(task.id) ||
      task.id < 1 ||
      taskIds.has(task.id) ||
      typeof task.text !== "string" ||
      !task.text.trim() ||
      task.text.length > 200 ||
      typeof task.completed !== "boolean"
    ) {
      return false;
    }

    taskIds.add(task.id);
    return true;
  });
}

function isValidFocusRecords(value) {
  return (
    Array.isArray(value) &&
    value.every((record) => {
      if (
        !record ||
        typeof record.taskName !== "string" ||
        !record.taskName.trim() ||
        typeof record.testMode !== "boolean" ||
        (record.id !== undefined &&
          record.id !== null &&
          (typeof record.id !== "string" || !record.id.trim())) ||
        (record.taskId !== undefined &&
          record.taskId !== null &&
          (!Number.isInteger(record.taskId) || record.taskId < 1)) ||
        (record.startedAt !== undefined &&
          record.startedAt !== null &&
          (typeof record.startedAt !== "string" ||
            !Number.isFinite(Date.parse(record.startedAt)))) ||
        (record.endedAt !== undefined &&
          (typeof record.endedAt !== "string" ||
            !Number.isFinite(Date.parse(record.endedAt)))) ||
        (record.completedAt !== undefined &&
          (typeof record.completedAt !== "string" ||
            !Number.isFinite(Date.parse(record.completedAt)))) ||
        (record.plannedDurationSeconds !== undefined &&
          (!Number.isInteger(record.plannedDurationSeconds) ||
            record.plannedDurationSeconds < 1)) ||
        (record.focusedSeconds !== undefined &&
          (!Number.isInteger(record.focusedSeconds) || record.focusedSeconds < 0)) ||
        (record.durationSeconds !== undefined &&
          (!Number.isInteger(record.durationSeconds) || record.durationSeconds < 1))
      ) {
        return false;
      }

      const hasEndTime =
        typeof record.endedAt === "string" || typeof record.completedAt === "string";
      const hasPlannedDuration =
        Number.isInteger(record.plannedDurationSeconds) ||
        Number.isInteger(record.durationSeconds);
      const hasFocusedDuration =
        Number.isInteger(record.focusedSeconds) ||
        Number.isInteger(record.durationSeconds);
      return hasEndTime && hasPlannedDuration && hasFocusedDuration;
    })
  );
}

function createUniqueRecordId(usedIds, reservedIds = new Set()) {
  let id;
  do {
    id =
      window.crypto && typeof window.crypto.randomUUID === "function"
        ? window.crypto.randomUUID()
        : `record-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  } while (usedIds.has(id) || reservedIds.has(id));
  usedIds.add(id);
  return id;
}

function upgradeFocusRecords(records) {
  const usedIds = new Set();
  const reservedIds = new Set(
    records
      .filter((record) => typeof record.id === "string" && record.id.trim())
      .map((record) => record.id)
  );
  let changed = false;
  const upgradedRecords = records.map((record) => {
    let id = record.id;
    if (!id || usedIds.has(id)) {
      id = createUniqueRecordId(usedIds, reservedIds);
      changed = true;
    } else {
      usedIds.add(id);
    }

    const taskId = record.taskId === undefined ? null : record.taskId;
    const startedAt = record.startedAt === undefined ? null : record.startedAt;
    const endedAt =
      record.endedAt === undefined ? record.completedAt : record.endedAt;
    const plannedDurationSeconds =
      record.plannedDurationSeconds === undefined
        ? record.durationSeconds
        : record.plannedDurationSeconds;
    const focusedSeconds =
      record.focusedSeconds === undefined
        ? record.durationSeconds
        : record.focusedSeconds;

    if (
      record.taskId === undefined ||
      record.startedAt === undefined ||
      record.endedAt === undefined ||
      record.plannedDurationSeconds === undefined ||
      record.focusedSeconds === undefined
    ) {
      changed = true;
    }

    return {
      ...record,
      id,
      taskId,
      taskName: record.taskName,
      startedAt,
      endedAt,
      plannedDurationSeconds,
      focusedSeconds
    };
  });

  return { records: upgradedRecords, changed };
}

function readStoredArray(key, label, validator) {
  try {
    const storedValue = window.localStorage.getItem(key);
    if (storedValue === null) {
      return [];
    }

    const parsedValue = JSON.parse(storedValue);
    if (!validator(parsedValue)) {
      throw new TypeError("Stored data has an invalid shape.");
    }
    return parsedValue;
  } catch (error) {
    blockedStorageKeys.add(key);
    reportStorageIssue(`無法讀取${label}，為避免覆蓋舊資料，本次不會寫入這項資料。`);
    return [];
  }
}

function writeStoredArray(key, label, value) {
  if (blockedStorageKeys.has(key)) {
    return;
  }

  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    blockedStorageKeys.add(key);
    reportStorageIssue(`無法儲存${label}，本次變更只保留在目前頁面。`);
  }
}

function loadSavedData() {
  tasks = readStoredArray(tasksStorageKey, "待辦事項", isValidTasks);
  const savedRecords = readStoredArray(
    recordsStorageKey,
    "專注紀錄",
    isValidFocusRecords
  );
  const upgrade = upgradeFocusRecords(savedRecords);
  focusRecords = upgrade.records;
  if (upgrade.changed) {
    writeStoredArray(recordsStorageKey, "專注紀錄", focusRecords);
  }
  nextTaskId = tasks.reduce((nextId, task) => Math.max(nextId, task.id + 1), 1);
}

function renderRecords() {
  recordList.replaceChildren();

  focusRecords.slice(0, 5).forEach((record) => {
    const item = document.createElement("li");
    item.className = "record-item";

    const taskName = document.createElement("span");
    taskName.className = "record-task";
    taskName.textContent = record.taskName;

    const details = document.createElement("span");
    details.className = "record-details";

    const focusDuration = document.createElement("span");
    focusDuration.textContent = `專注 ${formatDuration(record.focusedSeconds)}`;
    details.append(focusDuration);

    const plannedDuration = document.createElement("span");
    plannedDuration.textContent = `計畫 ${formatDuration(record.plannedDurationSeconds)}`;
    details.append(plannedDuration);

    if (record.testMode) {
      const testBadge = document.createElement("span");
      testBadge.className = "record-badge";
      testBadge.textContent = "測試模式";
      details.append(testBadge);
    }

    const completedTime = document.createElement("time");
    completedTime.dateTime = record.endedAt;
    completedTime.textContent = new Date(record.endedAt).toLocaleString("zh-TW");
    details.append(completedTime);

    item.append(taskName, details);
    recordList.append(item);
  });

  recordEmptyState.hidden = focusRecords.length > 0;
  renderTodaySummary();
  renderDailyReport();
}

function formatDuration(seconds) {
  return seconds % 60 === 0 ? `${seconds / 60} 分鐘` : `${seconds} 秒`;
}

function getLocalDateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function calculateTodaySummary(records, today) {
  const summary = calculateDailyReport(records, getLocalDateKey(today));

  return {
    count: summary.count,
    minutes: summary.minutes
  };
}

function calculateDailyReport(records, dateKey) {
  const officialRecords = records.filter(
    (record) => !record.testMode && getLocalDateKey(new Date(record.endedAt)) === dateKey
  );
  const tasksById = new Map();
  let totalSeconds = 0;

  officialRecords.forEach((record) => {
    totalSeconds += record.focusedSeconds;
    const taskKey =
      record.taskId === null ? `legacy:${record.taskName}` : `task:${record.taskId}`;
    const taskSummary = tasksById.get(taskKey) || {
      taskName: record.taskName,
      focusedSeconds: 0
    };
    taskSummary.focusedSeconds += record.focusedSeconds;
    tasksById.set(taskKey, taskSummary);
  });

  return {
    count: officialRecords.length,
    totalSeconds,
    minutes: Number((totalSeconds / 60).toFixed(2)),
    tasks: Array.from(tasksById.values()).sort(
      (first, second) => second.focusedSeconds - first.focusedSeconds
    )
  };
}

function getSelectedReportDate() {
  const selectedDate = reportDateInput.value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(selectedDate)) {
    const parsedDate = new Date(`${selectedDate}T00:00:00`);
    if (Number.isFinite(parsedDate.getTime()) && getLocalDateKey(parsedDate) === selectedDate) {
      return selectedDate;
    }
  }
  return getLocalDateKey(new Date());
}

function renderTodaySummary() {
  const summary = calculateTodaySummary(focusRecords, new Date());
  todayCount.textContent = String(summary.count);
  todayMinutes.textContent = String(summary.minutes);
}

function renderDailyReport() {
  const selectedDate = getSelectedReportDate();
  const report = calculateDailyReport(focusRecords, selectedDate);
  const longestTaskSeconds = Math.max(
    0,
    ...report.tasks.map((task) => task.focusedSeconds)
  );

  reportDateInput.value = selectedDate;
  reportCount.textContent = String(report.count);
  reportMinutes.textContent = String(report.minutes);
  reportTaskList.replaceChildren();

  report.tasks.forEach((task) => {
    const item = document.createElement("li");
    item.className = "report-task-item";

    const heading = document.createElement("div");
    heading.className = "report-task-heading";

    const taskName = document.createElement("span");
    taskName.className = "report-task-name";
    taskName.textContent = task.taskName;

    const duration = document.createElement("span");
    duration.className = "report-task-duration";
    duration.textContent = formatDuration(task.focusedSeconds);
    heading.append(taskName, duration);

    const bar = document.createElement("div");
    bar.className = "report-bar-track";
    bar.setAttribute("role", "meter");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    const percentage = Math.round((task.focusedSeconds / longestTaskSeconds) * 100);
    bar.setAttribute("aria-valuenow", String(percentage));
    bar.setAttribute("aria-label", `${task.taskName}，${formatDuration(task.focusedSeconds)}`);

    const fill = document.createElement("span");
    fill.className = "report-bar-fill";
    fill.style.width = `${percentage}%`;
    bar.append(fill);

    item.append(heading, bar);
    reportTaskList.append(item);
  });

  reportEmptyState.hidden = report.count > 0;
}

function renderTasks() {
  taskList.replaceChildren();

  tasks.forEach((task) => {
    const item = document.createElement("li");
    item.className = task.completed ? "task-item is-complete" : "task-item";

    const toggleButton = document.createElement("button");
    toggleButton.className = "task-toggle";
    toggleButton.type = "button";
    toggleButton.setAttribute("aria-pressed", String(task.completed));
    toggleButton.setAttribute(
      "aria-label",
      task.completed ? `恢復未完成：${task.text}` : `標記為完成：${task.text}`
    );
    toggleButton.disabled = task.id === lockedTaskId;
    toggleButton.addEventListener("click", () => {
      if (task.id === lockedTaskId) {
        return;
      }
      task.completed = !task.completed;
      writeStoredArray(tasksStorageKey, "待辦事項", tasks);
      renderTasks();
    });

    const text = document.createElement("span");
    text.className = "task-text";
    text.textContent = task.text;

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-button";
    deleteButton.type = "button";
    deleteButton.textContent = "刪除";
    deleteButton.setAttribute("aria-label", `刪除：${task.text}`);
    deleteButton.disabled = task.id === lockedTaskId;
    deleteButton.addEventListener("click", () => {
      if (task.id === lockedTaskId) {
        return;
      }
      tasks = tasks.filter((currentTask) => currentTask.id !== task.id);
      writeStoredArray(tasksStorageKey, "待辦事項", tasks);
      renderTasks();
    });

    item.append(toggleButton, text, deleteButton);
    taskList.append(item);
  });

  totalCount.textContent = String(tasks.length);
  remainingCount.textContent = String(tasks.filter((task) => !task.completed).length);
  emptyState.hidden = tasks.length > 0;
  renderFocusTaskOptions();
}

function getSelectedTask() {
  return tasks.find((task) => task.id === Number(focusTaskSelect.value) && !task.completed);
}

function renderFocusTaskOptions() {
  const previousValue = focusTaskSelect.value;
  const incompleteTasks = tasks.filter((task) => !task.completed);
  focusTaskSelect.replaceChildren();

  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = incompleteTasks.length ? "請選擇未完成事項" : "目前沒有未完成事項";
  focusTaskSelect.append(placeholder);

  incompleteTasks.forEach((task) => {
    const option = document.createElement("option");
    option.value = String(task.id);
    option.textContent = task.text;
    focusTaskSelect.append(option);
  });

  if (incompleteTasks.some((task) => String(task.id) === previousValue)) {
    focusTaskSelect.value = previousValue;
  } else if (lockedTaskId !== null) {
    focusTaskSelect.value = String(lockedTaskId);
  } else {
    focusTaskSelect.value = "";
  }

  focusTaskSelect.disabled = lockedTaskId !== null || incompleteTasks.length === 0;
  renderTimer();
}

function getCurrentDuration() {
  return testModeInput.checked ? testDurationMs : defaultDurationMs;
}

function formatTime(milliseconds) {
  const totalSeconds = Math.ceil(Math.max(0, milliseconds) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function renderTimer() {
  timerDisplay.textContent = formatTime(remainingMs);
  testModeInput.disabled = lockedTaskId !== null;
  timerStartButton.textContent =
    timerState === "paused"
      ? "繼續專注"
      : timerState === "running"
        ? "專注中"
        : timerState === "completed"
          ? "已完成"
          : "開始專注";
  timerStartButton.disabled =
    timerState === "running" ||
    timerState === "completed" ||
    (timerState === "idle" && !getSelectedTask());
  timerPauseButton.disabled = timerState !== "running";
  timerResetButton.disabled = timerState === "idle";
}

function setTimerStatus(message, completed) {
  timerStatus.textContent = message;
  timerStatus.classList.toggle("is-complete", completed);
}

function clearTimerInterval() {
  if (timerIntervalId !== null) {
    window.clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
}

function completeTimer() {
  if (timerState !== "running" || sessionRecordWritten) {
    return;
  }

  if (activeSegmentStartedAt !== null) {
    sessionFocusedMs += Math.max(0, performance.now() - activeSegmentStartedAt);
    activeSegmentStartedAt = null;
  }

  clearTimerInterval();
  deadline = null;
  remainingMs = 0;
  timerState = "completed";
  sessionRecordWritten = true;
  const endedAt = new Date().toISOString();
  const usedIds = new Set(focusRecords.map((record) => record.id));
  const focusedSeconds = Math.min(
    sessionDurationSeconds,
    Math.round(sessionFocusedMs / 1000)
  );
  focusRecords.unshift({
    id: createUniqueRecordId(usedIds),
    taskId: sessionTaskId,
    taskName: sessionTaskName,
    startedAt: sessionStartedAt,
    endedAt,
    plannedDurationSeconds: sessionDurationSeconds,
    focusedSeconds,
    testMode: sessionTestMode
  });
  lockedTaskId = null;
  writeStoredArray(recordsStorageKey, "專注紀錄", focusRecords);
  renderRecords();
  setTimerStatus(`專注完成！「${sessionTaskName}」已完成本次專注。`, true);
  renderTasks();
}

function updateTimer() {
  if (timerState !== "running") {
    return;
  }

  remainingMs = Math.max(0, deadline - performance.now());
  if (remainingMs === 0) {
    completeTimer();
    return;
  }

  renderTimer();
}

function startTimer() {
  if (timerState === "running" || timerState === "completed") {
    return;
  }

  if (timerState === "idle") {
    const selectedTask = getSelectedTask();
    if (!selectedTask) {
      return;
    }

    lockedTaskId = selectedTask.id;
    sessionTaskId = selectedTask.id;
    sessionTaskName = selectedTask.text;
    sessionDurationSeconds = getCurrentDuration() / 1000;
    sessionTestMode = testModeInput.checked;
    sessionRecordWritten = false;
    sessionStartedAt = new Date().toISOString();
    sessionFocusedMs = 0;
    activeSegmentStartedAt = performance.now();
    remainingMs = getCurrentDuration();
    setTimerStatus(`正在專注：「${sessionTaskName}」。`, false);
  } else if (timerState === "paused") {
    activeSegmentStartedAt = performance.now();
    setTimerStatus("專注已繼續。", false);
  }

  timerState = "running";
  deadline = performance.now() + remainingMs;
  if (timerIntervalId === null) {
    timerIntervalId = window.setInterval(updateTimer, 200);
  }
  renderTasks();
  renderTimer();
}

function pauseTimer() {
  if (timerState !== "running") {
    return;
  }

  updateTimer();
  if (timerState !== "running") {
    return;
  }

  if (activeSegmentStartedAt !== null) {
    sessionFocusedMs += Math.max(0, performance.now() - activeSegmentStartedAt);
    activeSegmentStartedAt = null;
  }
  clearTimerInterval();
  deadline = null;
  timerState = "paused";
  setTimerStatus("專注已暫停；目標與模式暫時鎖定。", false);
  renderTimer();
}

function resetTimer() {
  clearTimerInterval();
  deadline = null;
  lockedTaskId = null;
  sessionTaskId = null;
  sessionTaskName = "";
  sessionDurationSeconds = 0;
  sessionTestMode = false;
  sessionRecordWritten = false;
  sessionStartedAt = null;
  sessionFocusedMs = 0;
  activeSegmentStartedAt = null;
  timerState = "idle";
  remainingMs = getCurrentDuration();
  setTimerStatus("已重設。選擇一項未完成事項即可開始。", false);
  renderTasks();
}

taskForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = taskInput.value.trim();

  if (!text) {
    formError.hidden = false;
    taskInput.setAttribute("aria-invalid", "true");
    taskInput.focus();
    return;
  }

  tasks.push({ id: nextTaskId, text, completed: false });
  nextTaskId += 1;
  writeStoredArray(tasksStorageKey, "待辦事項", tasks);
  formError.hidden = true;
  taskInput.removeAttribute("aria-invalid");
  taskForm.reset();
  renderTasks();
  taskInput.focus();
});

focusTaskSelect.addEventListener("change", () => {
  renderTimer();
  if (timerState === "idle") {
    remainingMs = getCurrentDuration();
    setTimerStatus(
      getSelectedTask()
        ? `已選擇「${getSelectedTask().text}」，可以開始專注。`
        : "選擇一項未完成事項，即可開始。",
      false
    );
    renderTimer();
  }
});

testModeInput.addEventListener("change", () => {
  if (timerState !== "idle" || lockedTaskId !== null) {
    return;
  }

  remainingMs = getCurrentDuration();
  renderTimer();
});

reportDateInput.addEventListener("change", renderDailyReport);

timerStartButton.addEventListener("click", startTimer);
timerPauseButton.addEventListener("click", pauseTimer);
timerResetButton.addEventListener("click", resetTimer);

taskInput.addEventListener("input", () => {
  if (taskInput.value.trim()) {
    formError.hidden = true;
    taskInput.removeAttribute("aria-invalid");
  }
});

reportDateInput.value = getLocalDateKey(new Date());
loadSavedData();
renderRecords();
renderTasks();
