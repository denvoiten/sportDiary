"use strict";

const STORAGE_KEY = "dnevnik-trenirovok-v1";
const VERSION = 1;
const STRENGTH = "силовое";
const CARDIO = "кардио";
const PULSE_ERROR = "Введите целое число от 30 до 250 уд/мин или оставьте поле пустым.";
const DATE_FORMAT = new Intl.DateTimeFormat("ru", { dateStyle: "long", timeStyle: "short" });
const DECIMAL_FORMAT = new Intl.NumberFormat("ru", { maximumFractionDigits: 20 });
const DISTANCE_FORMAT = new Intl.NumberFormat("ru", { minimumFractionDigits: 1, maximumFractionDigits: 20 });
const RELATIVE_DATE = new Intl.RelativeTimeFormat("ru");
const screen = document.querySelector("#screen");
const storageMessage = document.querySelector("#storage-message");

const SET_FIELDS = {
  [STRENGTH]: [
    { key: "weight", label: "Вес, кг", placeholder: "—", valid: value => decimal(value) >= 0 },
    { key: "reps", label: "Повторы", placeholder: "8", valid: value => repetitionCount(value) > 0 },
  ],
  [CARDIO]: [
    { key: "distance", label: "Дистанция, км", placeholder: "5,0", valid: value => decimal(value) > 0 },
    { key: "duration", label: "Время", placeholder: "мм:сс", valid: value => durationSeconds(value) > 0 },
    { key: "pulse", label: "Средний пульс, уд/мин", placeholder: "—" },
  ],
};

function emptyData() {
  return { version: VERSION, exercises: [], workouts: [], lastExportAt: null };
}

let data = emptyData();
let storageReadable = true;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isId(value) {
  return typeof value === "string" && value.trim().length > 0 && !/[\uD800-\uDFFF]/u.test(value);
}

function isDate(value) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
}

function validSet(set, type) {
  if (!isRecord(set)) return false;
  const fields = SET_FIELDS[type].filter(field => field.key !== "pulse");
  return fields.every(({ key }) => typeof set[key] === "string" && set[key].length <= 32) &&
    (!Object.hasOwn(set, "pulse") || (type === CARDIO && validPulse(set.pulse)));
}

function validateData(value) {
  if (!isRecord(value) || value.version !== VERSION ||
      !Array.isArray(value.exercises) || !Array.isArray(value.workouts) ||
      (value.lastExportAt !== null && !isDate(value.lastExportAt))) {
    throw new Error("Не удалось распознать формат файла дневника.");
  }
  const types = new Map();
  for (const exercise of value.exercises) {
    if (!isRecord(exercise) || !isId(exercise.id) || types.has(exercise.id) ||
        typeof exercise.name !== "string" || !exercise.name.trim() || exercise.name.length > 100 ||
        (exercise.type !== STRENGTH && exercise.type !== CARDIO) || !isDate(exercise.updatedAt)) {
      throw new Error("В файле есть некорректное упражнение или повторяющийся ID упражнения.");
    }
    types.set(exercise.id, exercise.type);
  }

  const workoutIds = new Set();
  for (const workout of value.workouts) {
    if (!isRecord(workout) || !isId(workout.id) || workoutIds.has(workout.id) ||
        !isDate(workout.startedAt) || !isDate(workout.updatedAt) ||
        typeof workout.completed !== "boolean" || !Array.isArray(workout.entries)) {
      throw new Error("В файле есть некорректная тренировка или повторяющийся ID тренировки.");
    }
    workoutIds.add(workout.id);
    const entryIds = new Set();
    for (const entry of workout.entries) {
      if (!isRecord(entry) || !types.has(entry.exerciseId) || entryIds.has(entry.exerciseId) ||
          !Array.isArray(entry.sets) || !entry.sets.every(set => validSet(set, types.get(entry.exerciseId)))) {
        throw new Error("Проверьте подходы и список упражнений в файле. В одной из тренировок есть некорректная запись.");
      }
      entryIds.add(entry.exerciseId);
    }
  }
}

function readData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    const parsed = saved === null ? emptyData() : JSON.parse(saved);
    validateData(parsed);
    data = parsed;
    storageReadable = true;
    storageMessage.hidden = true;
  } catch {
    storageReadable = false;
    showNotice(storageMessage, "Не удалось открыть сохранённые данные. Проверьте доступ браузера к хранилищу.", true);
  }
}

function saveData(next) {
  if (!storageReadable) return false;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    data = next;
    storageMessage.hidden = true;
    return true;
  } catch {
    showNotice(storageMessage, "Не удалось сохранить изменение. Проверьте свободное место и доступ к хранилищу.", true);
    return false;
  }
}

function showNotice(target, message, error = false) {
  target.textContent = message;
  target.classList.toggle("notice-error", error);
  target.hidden = false;
}

function nextTimestamp(previous) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

function makeExercise(name, type) {
  return { id: crypto.randomUUID(), name, type, updatedAt: new Date().toISOString() };
}

function workoutById(id) {
  return data.workouts.find(workout => workout.id === id);
}

function sortedWorkouts() {
  return [...data.workouts].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

function editWorkout(id, change, extra = {}) {
  const workout = structuredClone(workoutById(id));
  change(workout);
  workout.updatedAt = nextTimestamp(workout.updatedAt);
  return saveData({ ...data, ...extra, workouts: data.workouts.map(item => item.id === id ? workout : item) });
}

function decimal(value) {
  const raw = value.trim();
  if (!/^(?:\d+(?:[,.]\d*)?|[,.]\d+)$/.test(raw)) return NaN;
  const parsed = Number(raw.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : NaN;
}

function repetitionCount(value) {
  const count = decimal(value);
  return Number.isSafeInteger(count) && count > 0 ? count : 0;
}

function repetitionTotalLabel(sets) {
  const total = sets.reduce((sum, set) => sum + BigInt(repetitionCount(set.reps)), 0n);
  return total > 0n ? `всего ${DECIMAL_FORMAT.format(total)} повт.` : "";
}

function durationSeconds(value) {
  const raw = value.trim();
  if (!/^(?:\d+:)?\d+:[0-5]\d$/.test(raw)) return NaN;
  const parts = raw.split(":");
  if (parts.length === 3 && !/^[0-5]\d$/.test(parts[1])) return NaN;
  const seconds = parts.reduce((total, part) => total * 60 + Number(part), 0);
  return Number.isSafeInteger(seconds) ? seconds : NaN;
}

function validPulse(value) {
  return Number.isInteger(value) && value >= 30 && value <= 250;
}

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatDuration(seconds, showHours = false) {
  const minutes = Math.floor(seconds / 60);
  if (showHours && minutes >= 60) {
    return `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:${pad(seconds % 60)}`;
  }
  return `${minutes}:${pad(seconds % 60)}`;
}

function cardioSummary(set) {
  const distance = decimal(set.distance);
  const seconds = durationSeconds(set.duration);
  const pulse = set.pulse === undefined ? "" : `, пульс ${set.pulse}`;
  if (!(distance > 0 && seconds > 0)) return pulse ? `Пульс ${set.pulse} уд/мин` : "";
  const pace = Math.round(seconds / distance);
  const paceText = Number.isSafeInteger(pace) ? ` (${formatDuration(pace)}/км)` : "";
  return `${DISTANCE_FORMAT.format(distance)} км за ${formatDuration(seconds, true)}${paceText}${pulse}`;
}

function strengthSummary(sets) {
  const groups = [];
  for (const set of sets) {
    const reps = repetitionCount(set.reps);
    if (!reps) continue;
    const parsedWeight = decimal(set.weight);
    const weight = parsedWeight >= 0 ? parsedWeight : null;
    if (groups.at(-1)?.weight !== weight) groups.push({ weight, reps: [] });
    groups.at(-1).reps.push(DECIMAL_FORMAT.format(reps));
  }
  const details = groups.map(group => group.weight === null
    ? group.reps.join(", ")
    : `${DECIMAL_FORMAT.format(group.weight)} кг × ${group.reps.join(", ")}`);
  const total = repetitionTotalLabel(sets);
  if (total) details.push(total);
  return details.join(" · ");
}

function previousSets(workout, exerciseId) {
  for (const previous of sortedWorkouts()) {
    if (previous.startedAt >= workout.startedAt) continue;
    const entry = previous.entries.find(item => item.exerciseId === exerciseId);
    if (entry) return entry.sets;
  }
  return null;
}

function element(tag, className = "", content = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = content;
  return node;
}

function button(label, style, onClick) {
  const node = element("button", `button button-${style}`, label);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

function mount(template, target = screen) {
  target.replaceChildren(document.querySelector(`#${template}-template`).content.cloneNode(true));
}

function workoutLink(id) {
  return `#training/${encodeURIComponent(id)}`;
}

function calendarDay(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

function updateExportStatus() {
  const days = data.lastExportAt === null ? null :
    Math.max(0, calendarDay(new Date()) - calendarDay(new Date(data.lastExportAt)));
  const date = days === null ? "ещё не делали" : days === 0 ? "сегодня" : RELATIVE_DATE.format(-days, "day");
  for (const target of screen.querySelectorAll("[data-export-status]")) {
    target.textContent = `Последний экспорт: ${date}`;
    target.classList.toggle("overdue", days === null || days > 14);
  }
}

function renderHome() {
  mount("home");
  updateExportStatus();
  const workouts = sortedWorkouts();
  const active = workouts.find(workout => !workout.completed);
  const start = screen.querySelector("#start-training");
  if (active) {
    start.textContent = "Продолжить";
    const caption = screen.querySelector("#active-training");
    caption.textContent = `Начата ${DATE_FORMAT.format(new Date(active.startedAt))}`;
    caption.hidden = false;
  }
  start.addEventListener("click", () => {
    if (active) {
      location.hash = workoutLink(active.id);
      return;
    }
    const now = new Date().toISOString();
    const workout = { id: crypto.randomUUID(), startedAt: now, updatedAt: now, completed: false, entries: [] };
    if (saveData({ ...data, workouts: [...data.workouts, workout] })) location.hash = workoutLink(workout.id);
  });

  const list = screen.querySelector("#history-list");
  screen.querySelector("#empty-history").hidden = workouts.length > 0;
  const exercises = new Map(data.exercises.map(exercise => [exercise.id, exercise]));
  for (const workout of workouts) {
    const card = element("a", "history-card");
    card.href = workoutLink(workout.id);
    const body = element("div");
    const title = element("div", "history-title");
    const date = element("time", "", DATE_FORMAT.format(new Date(workout.startedAt)));
    date.dateTime = workout.startedAt;
    title.append(date);
    if (!workout.completed) title.append(element("span", "tag draft", "В процессе"));
    const details = element("div", "history-details");
    const strength = workout.entries.filter(entry => exercises.get(entry.exerciseId).type === STRENGTH);
    if (strength.length) {
      details.append(element("p", "", strength.map(entry => exercises.get(entry.exerciseId).name).join(", ")));
    }
    for (const entry of workout.entries) {
      const exercise = exercises.get(entry.exerciseId);
      if (exercise.type !== CARDIO) continue;
      const summary = entry.sets.map(cardioSummary).filter(Boolean).join(" · ");
      details.append(element("p", "", summary ? `${exercise.name} — ${summary}` : exercise.name));
    }
    if (!workout.entries.length) details.append(element("p", "", "Без упражнений"));
    body.append(title, details);
    card.append(body);
    const row = element("li");
    row.append(card);
    list.append(row);
  }
}

function renderExerciseForm(target, onCreate) {
  mount("exercise-form", target);
  const form = target.querySelector("form");
  const name = form.elements.namedItem("name");
  name.addEventListener("input", () => name.setCustomValidity(""));
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!name.value.trim()) {
      name.setCustomValidity("Введите название упражнения.");
      name.reportValidity();
      return;
    }
    onCreate(makeExercise(name.value.trim(), form.elements.namedItem("type").value));
  });
}

function renderPicker(workout) {
  const form = screen.querySelector("#pick-exercise");
  const select = form.elements.namedItem("exercise");
  const added = new Set(workout.entries.map(entry => entry.exerciseId));
  const available = data.exercises.filter(exercise => !added.has(exercise.id));
  form.hidden = available.length === 0;
  for (const exercise of available) {
    const option = element("option", "", `${exercise.name} · ${exercise.type}`);
    option.value = exercise.id;
    select.append(option);
  }

  const add = (exerciseId, extra) => {
    if (editWorkout(workout.id, item => item.entries.unshift({ exerciseId, sets: [] }), extra)) {
      renderTraining(workoutById(workout.id));
      screen.querySelector(".add-set").focus();
    }
  };
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (select.value) add(select.value);
  });
  renderExerciseForm(screen.querySelector("#create-in-training"), exercise => {
    add(exercise.id, { exercises: [...data.exercises, exercise] });
  });
}

function renderTraining(workout) {
  mount("training");
  screen.querySelector("#training-date").textContent = DATE_FORMAT.format(new Date(workout.startedAt));
  const status = screen.querySelector("#training-status");
  status.textContent = workout.completed ? "Завершена" : "В процессе";
  status.classList.toggle("draft", !workout.completed);
  renderPicker(workout);

  const entries = screen.querySelector("#training-entries");
  const exercises = new Map(data.exercises.map(exercise => [exercise.id, exercise]));
  workout.entries.forEach((entry, index) => {
    entries.append(renderEntry(workout, entry, index, exercises.get(entry.exerciseId)));
  });

  const finish = screen.querySelector("#finish-training");
  finish.hidden = workout.completed;
  finish.addEventListener("click", () => {
    if (editWorkout(workout.id, item => { item.completed = true; })) location.hash = "#home";
  });
  screen.querySelector("#delete-training").addEventListener("click", () => {
    if (!window.confirm("Удалить тренировку и все её подходы?")) return;
    const workouts = data.workouts.filter(item => item.id !== workout.id);
    if (saveData({ ...data, workouts })) location.hash = "#home";
  });
}

function renderEntry(workout, entry, entryIndex, exercise) {
  const type = exercise.type;
  const article = element("article", "panel training-entry");
  const heading = element("div", "exercise-heading");
  const title = element("div");
  const name = element("h2", "", exercise.name);
  title.append(name, element("span", "tag", exercise.type));
  const deleteExercise = button("Удалить", "danger", () => {
    if (editWorkout(workout.id, item => { item.entries.splice(entryIndex, 1); })) {
      renderTraining(workoutById(workout.id));
      screen.querySelector("#exercise-picker summary").focus();
    }
  });
  deleteExercise.setAttribute("aria-label", `Удалить упражнение «${exercise.name}» из тренировки`);
  heading.append(title, deleteExercise);

  const previous = previousSets(workout, exercise.id);
  const summary = previous && (type === STRENGTH
    ? strengthSummary(previous)
    : previous.map(cardioSummary).filter(Boolean).join(" · "));
  const previousLine = element("p", "previous");
  previousLine.append(element("strong", "", "В прошлый раз: "), summary || (previous ? "нет данных о подходах" : "ещё не выполняли"));

  const list = element("ol", "set-list");
  entry.sets.forEach((set, index) => list.append(renderSet(workout.id, entryIndex, type, set, index)));
  if (type === STRENGTH) {
    const total = element("span", "repetition-total");
    name.append(total);
    const refreshTotal = () => {
      const sets = workoutById(workout.id).entries[entryIndex].sets;
      const label = repetitionTotalLabel(sets);
      total.textContent = label ? ` · ${label}` : "";
    };
    refreshTotal();
    list.addEventListener("input", event => {
      if (event.target.name === "reps") refreshTotal();
    });
  }
  const add = button("+ Подход", "secondary", () => {
    const lastSet = workoutById(workout.id).entries[entryIndex].sets.at(-1) ?? previous?.at(-1);
    const set = lastSet ? { ...lastSet } : type === STRENGTH
      ? { weight: "", reps: "" }
      : { distance: "", duration: "" };
    if (editWorkout(workout.id, item => { item.entries[entryIndex].sets.push(set); })) {
      renderTraining(workoutById(workout.id));
      screen.querySelectorAll(".training-entry")[entryIndex].querySelector(".set-row:last-child input").focus();
    }
  });
  add.classList.add("add-set");
  article.append(heading, previousLine, list, add);
  return article;
}

function renderSet(workoutId, entryIndex, type, set, index) {
  const row = element("li", type === CARDIO ? "set-row cardio" : "set-row");
  row.append(element("p", "set-number", `Подход ${index + 1}`));
  const error = element("p", "set-error");
  error.id = `pulse-error-${entryIndex}-${index}`;
  error.setAttribute("role", "alert");
  error.hidden = true;
  const summary = element("p", "set-summary");
  const currentSet = () => workoutById(workoutId).entries[entryIndex].sets[index];
  const refreshSummary = () => {
    summary.textContent = cardioSummary(currentSet());
    summary.hidden = !summary.textContent;
  };

  for (const field of SET_FIELDS[type]) {
    const { key } = field;
    const label = element("label", `field set-${key}`, field.label);
    const input = element("input");
    input.name = key;
    input.type = "text";
    input.inputMode = key === "duration" ? "text" : "decimal";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.maxLength = 32;
    input.placeholder = field.placeholder;
    input.value = set[key] ?? "";
    if (key === "duration") input.title = "Формат времени: мм:сс или ч:мм:сс";
    if (key === "pulse") input.setAttribute("aria-describedby", error.id);
    const markInvalid = invalid => {
      if (invalid) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    };
    const isInvalid = raw => raw.trim() !== "" && !field.valid(raw);
    if (key !== "pulse") markInvalid(isInvalid(input.value));
    input.addEventListener("input", () => {
      const raw = input.value;
      let value = raw;
      if (key === "pulse") {
        const cleaned = raw.trim();
        value = cleaned === "" ? undefined : /^\d+$/.test(cleaned) ? Number(cleaned) : NaN;
        const invalid = value !== undefined && !validPulse(value);
        markInvalid(invalid);
        error.hidden = !invalid;
        error.textContent = invalid ? PULSE_ERROR : "";
        if (invalid) return;
      } else {
        markInvalid(isInvalid(raw));
      }
      if (currentSet()[key] === value) return;
      if (editWorkout(workoutId, workout => {
        const target = workout.entries[entryIndex].sets[index];
        if (value === undefined) delete target[key];
        else target[key] = value;
      }) && type === CARDIO) refreshSummary();
    });
    label.append(input);
    row.append(label);
  }

  const remove = button("×", "danger", () => {
    if (editWorkout(workoutId, item => { item.entries[entryIndex].sets.splice(index, 1); })) {
      renderTraining(workoutById(workoutId));
      const entry = screen.querySelectorAll(".training-entry")[entryIndex];
      const next = entry.querySelectorAll(".set-row")[index]?.querySelector("input");
      (next ?? entry.querySelector(".add-set")).focus();
    }
  });
  remove.classList.add("remove-set");
  remove.setAttribute("aria-label", `Удалить подход ${index + 1}`);
  row.append(remove);
  if (type === CARDIO) {
    refreshSummary();
    row.append(error, summary);
  }
  return row;
}

function renderExercises() {
  mount("exercises");
  renderExerciseForm(screen.querySelector("#create-exercise"), exercise => {
    if (saveData({ ...data, exercises: [...data.exercises, exercise] })) {
      renderExercises();
      screen.querySelector("#create-exercise input").focus();
    }
  });

  const list = screen.querySelector("#exercise-list");
  screen.querySelector("#empty-exercises").hidden = data.exercises.length > 0;
  const used = new Set(data.workouts.flatMap(workout => workout.entries.map(entry => entry.exerciseId)));
  for (const [index, exercise] of data.exercises.entries()) {
    const row = element("li", "panel");
    const heading = element("div", "exercise-heading");
    const title = element("div");
    title.append(element("h2", "", exercise.name), element("span", "tag", exercise.type));
    heading.append(title);
    if (!used.has(exercise.id)) {
      const remove = button("Удалить", "danger", () => {
        const exercises = data.exercises.filter(item => item.id !== exercise.id);
        if (saveData({ ...data, exercises })) {
          renderExercises();
          screen.querySelector("#create-exercise input").focus();
        }
      });
      remove.setAttribute("aria-label", `Удалить упражнение «${exercise.name}»`);
      heading.append(remove);
    }

    const rename = element("details", "rename");
    const form = element("form", "form-row");
    const label = element("label", "field field-grow", "Новое название");
    const input = element("input");
    input.type = "text";
    input.required = true;
    input.maxLength = 100;
    input.value = exercise.name;
    input.addEventListener("input", () => input.setCustomValidity(""));
    label.append(input);
    const submit = element("button", "button button-secondary", "Сохранить");
    submit.type = "submit";
    form.append(label, submit);
    form.addEventListener("submit", event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) {
        input.setCustomValidity("Введите название упражнения.");
        input.reportValidity();
        return;
      }
      if (name === exercise.name) {
        rename.open = false;
        rename.querySelector("summary").focus();
        return;
      }
      const updated = { ...exercise, name, updatedAt: nextTimestamp(exercise.updatedAt) };
      const exercises = data.exercises.map(item => item.id === exercise.id ? updated : item);
      if (saveData({ ...data, exercises })) {
        renderExercises();
        screen.querySelectorAll(".rename summary")[index].focus();
      }
    });
    rename.append(element("summary", "", "Переименовать"), form);
    row.append(heading, rename);
    list.append(row);
  }
}

function mergeRecords(current, incoming) {
  const records = new Map(current.map(item => [item.id, item]));
  let added = 0;
  let updated = 0;
  for (const item of incoming) {
    const existing = records.get(item.id);
    if (!existing) {
      records.set(item.id, item);
      added++;
    } else if (item.updatedAt > existing.updatedAt) {
      records.set(item.id, item);
      updated++;
    }
  }
  return { items: [...records.values()], added, updated };
}

function localDateStamp(now) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function renderData() {
  mount("data");
  updateExportStatus();
  const message = screen.querySelector("#data-message");
  screen.querySelector("#export-data").addEventListener("click", () => {
    if (!storageReadable) return;
    const now = new Date();
    const next = { ...data, lastExportAt: now.toISOString() };
    if (!saveData(next)) return;
    const file = new Blob([JSON.stringify(next, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = `dnevnik-${localDateStamp(now)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    updateExportStatus();
    showNotice(message, "JSON-файл передан браузеру для скачивания.");
  });

  const input = screen.querySelector("#import-file");
  const choose = screen.querySelector("#choose-file");
  choose.addEventListener("click", () => input.click());
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.value = "";
    if (!file) return;
    choose.disabled = true;
    try {
      let content;
      try {
        content = await file.text();
      } catch {
        throw new Error("Не удалось прочитать файл. Выберите его ещё раз.");
      }
      let incoming;
      try {
        incoming = JSON.parse(content);
      } catch {
        throw new Error("Файл не является корректным JSON.");
      }
      validateData(incoming);
      const exercises = mergeRecords(data.exercises, incoming.exercises);
      const workouts = mergeRecords(data.workouts, incoming.workouts);
      const merged = { ...data, exercises: exercises.items, workouts: workouts.items };
      try {
        validateData(merged);
      } catch {
        throw new Error("Данные из файла конфликтуют с типом упражнения в сохранённой тренировке.");
      }
      if (!saveData(merged)) throw new Error("Не удалось записать результат импорта в хранилище.");
      showNotice(message, `Упражнения — добавлено ${exercises.added}, обновлено ${exercises.updated}. Тренировки — добавлено ${workouts.added}, обновлено ${workouts.updated}.`);
    } catch (error) {
      showNotice(message, `Ошибка импорта. ${error.message} Текущие данные сохранены.`, true);
    } finally {
      choose.disabled = false;
    }
  });
}

function renderRoute(focusHeading = false) {
  const route = location.hash.slice(1);
  let section = "home";
  if (route === "exercises") {
    section = "exercises";
    renderExercises();
  } else if (route === "data") {
    section = "data";
    renderData();
  } else if (route.startsWith("training/")) {
    let id;
    try {
      id = decodeURIComponent(route.slice("training/".length));
    } catch {
      id = "";
    }
    const workout = workoutById(id);
    if (workout) renderTraining(workout);
    else renderHome();
  } else {
    renderHome();
  }
  for (const link of document.querySelectorAll(".navigation a")) {
    if (link.dataset.section === section) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (focusHeading) {
    window.scrollTo(0, 0);
    const heading = screen.querySelector("h1");
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}

navigator.storage?.persist?.().catch(() => {});
readData();
renderRoute();
window.addEventListener("hashchange", () => renderRoute(true));
window.addEventListener("storage", event => {
  if (event.key !== STORAGE_KEY && event.key !== null) return;
  readData();
  if (storageReadable) renderRoute();
});
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("./sw.js").catch(error => {
    console.warn("Не удалось включить офлайн-режим.", error);
  });
}
