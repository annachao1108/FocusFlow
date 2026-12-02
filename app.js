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

let tasks = [];
let nextTaskId = 1;
const defaultDurationMs = 25 * 60 * 1000;
const testDurationMs = 10 * 1000;
let timerState = "idle";
let remainingMs = defaultDurationMs;
let deadline = null;
let timerIntervalId = null;
let lockedTaskId = null;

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
  clearTimerInterval();
  deadline = null;
  remainingMs = 0;
  timerState = "completed";
  const completedTask = tasks.find((task) => task.id === lockedTaskId);
  const taskName = completedTask ? completedTask.text : "專注目標";
  lockedTaskId = null;
  setTimerStatus(`專注完成！「${taskName}」已完成本次專注。`, true);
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
    remainingMs = getCurrentDuration();
    setTimerStatus(`正在專注：「${selectedTask.text}」。`, false);
  } else if (timerState === "paused") {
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

timerStartButton.addEventListener("click", startTimer);
timerPauseButton.addEventListener("click", pauseTimer);
timerResetButton.addEventListener("click", resetTimer);

taskInput.addEventListener("input", () => {
  if (taskInput.value.trim()) {
    formError.hidden = true;
    taskInput.removeAttribute("aria-invalid");
  }
});

testModeInput.checked = false;
renderTasks();
