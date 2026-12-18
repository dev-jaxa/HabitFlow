(() => {
  "use strict";

  const STORAGE_KEY = "habitflow_data_v3";
  const PREVIOUS_STORAGE_KEY = "habitflow_data_v2";
  const LEGACY_STORAGE_KEY = "habitflow_data_v1";
  const LEGACY_THEME_KEY = "habitflow_theme";
  const LEGACY_SOUND_KEY = "habitflow_sound";
  const MAX_HABITS = 7;
  const MAX_BACKUP_BYTES = 2 * 1024 * 1024;
  const MAX_DATES_PER_HABIT = 20000;

  const THEMES = ["github-terminal", "light", "dark", "monochrome", "nord", "gruvbox", "catppuccin"];
  const THEME_COLORS = { "github-terminal": "#0d1117", light: "#f4f6fb", dark: "#0f172a", monochrome: "#080808", nord: "#2e3440", gruvbox: "#282828", catppuccin: "#1e1e2e" };
  const EMOJIS = ["💧", "📚", "🏃", "🧘", "💻", "🥗", "🛌", "✍️"];
  const COLORS = ["#4f46e5", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#06b6d4"];
  const WEEKDAYS = [
    { day: 1, label: "Пн" },
    { day: 2, label: "Вт" },
    { day: 3, label: "Ср" },
    { day: 4, label: "Чт" },
    { day: 5, label: "Пт" },
    { day: 6, label: "Сб" },
    { day: 0, label: "Вс" }
  ];

  const VIEW_TITLES = {
    dashboard: "Дашборд",
    matrix: "Месячная матрица (1–31)",
    today: "Привычки на сегодня",
    settings: "Настройки и бэкап"
  };

  let loadWarning = "";
  let shouldPersistInitialState = false;
  let state = loadState();
  let activeView = "dashboard";
  let activeTab = "today";
  const clockNow = new Date();
  let selectedYear = clockNow.getFullYear();
  let selectedMonth = clockNow.getMonth();
  let selectedEmoji = EMOJIS[0];
  let selectedColor = COLORS[0];
  let lastNotifiedMinute = "";
  let audioCtx = null;
  let modalReturnFocus = null;
  let dailyRefreshTimer = null;
  let lastRenderedDate = "";
  let selectedLogDate = "";
  let dayDraft = [];
  let dayReturnFocus = null;

  const els = {
    navItems: document.querySelectorAll(".nav-item[data-view]"),
    viewPanels: document.querySelectorAll(".view-panel"),
    viewTitle: document.getElementById("viewTitle"),
    currentDate: document.getElementById("currentDate"),
    sidebarLimit: document.getElementById("sidebarLimit"),
    sidebarAddBtn: document.getElementById("sidebarAddBtn"),
    prevMonthBtn: document.getElementById("prevMonthBtn"),
    nextMonthBtn: document.getElementById("nextMonthBtn"),
    selectedMonthLabel: document.getElementById("selectedMonthLabel"),
    soundToggleBtn: document.getElementById("soundToggleBtn"),
    themeSelect: document.getElementById("themeSelect"),

    // Dashboard
    kpiToday: document.getElementById("kpiToday"),
    kpiTodaySub: document.getElementById("kpiTodaySub"),
    kpiMonth: document.getElementById("kpiMonth"),
    kpiMonthSub: document.getElementById("kpiMonthSub"),
    kpiStreak: document.getElementById("kpiStreak"),
    kpiCount: document.getElementById("kpiCount"),
    calendarMonthTitle: document.getElementById("calendarMonthTitle"),
    monthCalendar: document.getElementById("monthCalendar"),
    monthPlanSub: document.getElementById("monthPlanSub"),
    monthDonutArc: document.getElementById("monthDonutArc"),
    monthDonutPercent: document.getElementById("monthDonutPercent"),
    dashboardTodayList: document.getElementById("dashboardTodayList"),
    dashAddBtn: document.getElementById("dashAddBtn"),
    breakdownSvg: document.getElementById("breakdownSvg"),
    breakdownLegend: document.getElementById("breakdownLegend"),
    kpiCards: document.querySelectorAll(".kpi-card[data-target-view]"),

    // Matrix
    matrixAddBtn: document.getElementById("matrixAddBtn"),
    matrixWrapper: document.getElementById("matrixWrapper"),

    // Today
    progressText: document.getElementById("progressText"),
    progressPercent: document.getElementById("progressPercent"),
    todayDetailsBtn: document.getElementById("todayDetailsBtn"),
    progressFill: document.getElementById("progressFill"),
    progressTrack: document.querySelector(".progress-track"),
    tabToday: document.getElementById("tabToday"),
    tabAll: document.getElementById("tabAll"),
    habitLimitBadge: document.getElementById("habitLimitBadge"),
    habitsList: document.getElementById("habitsList"),

    // Settings
    exportBtn: document.getElementById("exportBtn"),
    importInput: document.getElementById("importInput"),
    demoDataBtn: document.getElementById("demoDataBtn"),

    // Modal
    habitModal: document.getElementById("habitModal"),
    dayDetailModal: document.getElementById("dayDetailModal"),
    dayDetailTitle: document.getElementById("dayDetailTitle"),
    dayDetailSummary: document.getElementById("dayDetailSummary"),
    dayDetailList: document.getElementById("dayDetailList"),
    dayDetailCloseBtn: document.getElementById("dayDetailCloseBtn"),
    dayDetailCancelBtn: document.getElementById("dayDetailCancelBtn"),
    dayDetailSaveBtn: document.getElementById("dayDetailSaveBtn"),
    modalTitle: document.getElementById("modalTitle"),
    closeModalBtn: document.getElementById("closeModalBtn"),
    cancelModalBtn: document.getElementById("cancelModalBtn"),
    habitForm: document.getElementById("habitForm"),
    habitIdInput: document.getElementById("habitIdInput"),
    habitNameInput: document.getElementById("habitNameInput"),
    emojiPicker: document.getElementById("emojiPicker"),
    colorPicker: document.getElementById("colorPicker"),
    daysPicker: document.getElementById("daysPicker"),
    reminderInput: document.getElementById("reminderInput"),
    toast: document.getElementById("toast")
  };

  function safeGetItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function makeId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
      }
    } catch {
      // Continue with a local fallback when secure random IDs are unavailable.
    }
    return `habit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function toDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function todayKey() {
    return toDateKey(new Date());
  }

  function dateFromKey(key) {
    if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
    const [year, month, day] = key.split("-").map(Number);
    if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(year, month - 1, day);
    return toDateKey(date) === key ? date : null;
  }

  function isValidReminder(value) {
    return typeof value === "string" && (value === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
  }

  function normalizeHabit(raw, strict = false, allowMissingStartDate = false, allowMissingDailyEntries = false) {
    const fail = (message) => {
      if (strict) throw new Error(message);
      return null;
    };
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fail("Неверная структура привычки.");

    const name = typeof raw.name === "string" ? raw.name.trim() : "";
    if (!name || name.length > 50) return fail("Название привычки должно содержать от 1 до 50 символов.");

    const idOkay = typeof raw.id === "string" && /^[\w-]{1,80}$/.test(raw.id);
    if (strict && !idOkay) return fail("У привычки отсутствует корректный ID.");
    const id = idOkay ? raw.id : makeId();

    const emojiOkay = EMOJIS.includes(raw.emoji);
    if (strict && !emojiOkay) return fail("В резервной копии есть неподдерживаемая иконка.");
    const emoji = emojiOkay ? raw.emoji : EMOJIS[0];

    const colorOkay = COLORS.includes(raw.color);
    if (strict && !colorOkay) return fail("В резервной копии есть неподдерживаемый цвет.");
    const color = colorOkay ? raw.color : COLORS[0];

    const frequencyOkay = raw.frequency === "daily" || raw.frequency === "custom";
    if (strict && !frequencyOkay) return fail("У привычки указано неизвестное расписание.");
    let normalizedFrequency = frequencyOkay ? raw.frequency : "daily";

    let days = Array.isArray(raw.days)
      ? [...new Set(raw.days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
      : [];
    if (strict && (!Array.isArray(raw.days) || raw.days.some((day) => !Number.isInteger(day) || day < 0 || day > 6))) {
      return fail("В резервной копии есть некорректные дни недели.");
    }
    if (strict && raw.days.length !== days.length) return fail("В резервной копии повторяются дни недели.");
    if (normalizedFrequency === "custom" && days.length === 0) {
      if (strict) return fail("Для привычки нужно выбрать хотя бы один день недели.");
      normalizedFrequency = "daily";
      days = [1, 2, 3, 4, 5, 6, 0];
    }

    const reminderValue = raw.reminder == null ? "" : raw.reminder;
    if (!isValidReminder(reminderValue)) {
      if (strict) return fail("В резервной копии указано некорректное время напоминания.");
    }
    const reminder = isValidReminder(reminderValue) ? reminderValue : "";

    if (raw.completedDates != null && !Array.isArray(raw.completedDates)) {
      if (strict) return fail("История выполнения должна быть списком дат.");
    }
    const rawDates = Array.isArray(raw.completedDates) ? raw.completedDates : [];
    if (rawDates.length > MAX_DATES_PER_HABIT) {
      if (strict) return fail("В резервной копии слишком много дат для одной привычки.");
    }
    const currentDay = todayKey();
    const completedDates = [];
    const seenDates = new Set();
    rawDates.slice(0, MAX_DATES_PER_HABIT).forEach((dateKey) => {
      const date = dateFromKey(dateKey);
      if (!date || dateKey > currentDay) {
        if (strict) throw new Error("В истории есть неверная или будущая дата.");
        return;
      }
      if (!seenDates.has(dateKey)) {
        seenDates.add(dateKey);
        completedDates.push(dateKey);
      } else if (strict) {
        throw new Error("В истории одной привычки повторяется дата.");
      }
    });

    const inferredStartDate = [...completedDates].sort()[0] || currentDay;
    const hasStartDate = typeof raw.startDate === "string";
    const parsedStartDate = hasStartDate ? dateFromKey(raw.startDate) : null;
    if (strict && !hasStartDate && !allowMissingStartDate) {
      return fail("У привычки отсутствует дата создания.");
    }
    if (strict && hasStartDate && !parsedStartDate) return fail("В резервной копии указана некорректная дата создания.");
    if (strict && hasStartDate && raw.startDate > currentDay) return fail("Дата создания не может быть будущей.");
    const startDate = parsedStartDate && raw.startDate <= currentDay ? raw.startDate : inferredStartDate;
    const preStartDates = completedDates.filter((dateKey) => dateKey < startDate);
    if (strict && preStartDates.length) return fail("История содержит отметку раньше даты создания привычки.");
    const validCompletedDates = preStartDates.length
      ? completedDates.filter((dateKey) => dateKey >= startDate)
      : completedDates;

    const rawEntries = raw.dailyEntries;
    if (strict && rawEntries == null && !allowMissingDailyEntries) {
      return fail("У привычки отсутствует журнал дневных заметок.");
    }
    if (rawEntries != null && (typeof rawEntries !== "object" || Array.isArray(rawEntries))) {
      if (strict) return fail("Журнал заметок имеет неверный формат.");
    }
    const dailyEntries = Object.create(null);
    if (rawEntries && typeof rawEntries === "object" && !Array.isArray(rawEntries)) {
      const entryDates = Object.keys(rawEntries);
      if (strict && entryDates.length > MAX_DATES_PER_HABIT) return fail("В резервной копии слишком много дневных записей.");
      entryDates.slice(0, MAX_DATES_PER_HABIT).forEach((entryDate) => {
        const entry = rawEntries[entryDate];
        const validEntryDate = dateFromKey(entryDate) && entryDate <= currentDay && entryDate >= startDate;
        const validEntry = entry && typeof entry === "object" && !Array.isArray(entry)
          && (entry.note == null || (typeof entry.note === "string" && entry.note.length <= 500))
          && (entry.result == null || (typeof entry.result === "string" && entry.result.length <= 200));
        if (!validEntryDate || !validEntry) {
          if (strict) throw new Error("В дневных заметках есть некорректная дата или текст.");
          return;
        }
        const note = typeof entry.note === "string" ? entry.note.trim() : "";
        const result = typeof entry.result === "string" ? entry.result.trim() : "";
        if (note || result) dailyEntries[entryDate] = { note, result };
      });
    }

    return { id, name, emoji, color, frequency: normalizedFrequency, days, reminder, startDate, completedDates: validCompletedDates, dailyEntries };
  }

  function normalizeLocalData(raw) {
    const rawHabits = Array.isArray(raw.habits) ? raw.habits : [];
    if (rawHabits.length > MAX_HABITS) loadWarning = "В сохранённых данных было больше 7 привычек; загружены первые 7.";
    const usedIds = new Set();
    const habits = rawHabits.slice(0, MAX_HABITS).map((habit) => normalizeHabit(habit, false, true, true)).filter(Boolean);
    if (habits.length < Math.min(rawHabits.length, MAX_HABITS) && !loadWarning) {
      loadWarning = "Часть повреждённых привычек не удалось загрузить. Сохранённый источник в браузере не удалён.";
    }
    habits.forEach((habit) => {
      if (usedIds.has(habit.id)) habit.id = makeId();
      usedIds.add(habit.id);
    });

    const themeFromOldStorage = safeGetItem(LEGACY_THEME_KEY);
    const soundFromOldStorage = safeGetItem(LEGACY_SOUND_KEY);
    const rawPreferences = raw.preferences && typeof raw.preferences === "object" ? raw.preferences : {};
    const storedTheme = rawPreferences.theme || themeFromOldStorage;
    const storedSound = typeof rawPreferences.soundEnabled === "boolean"
      ? rawPreferences.soundEnabled
      : soundFromOldStorage !== "off";

    return {
      habits,
      preferences: {
        theme: THEMES.includes(storedTheme) ? storedTheme : "github-terminal",
        soundEnabled: storedSound
      }
    };
  }

  function loadState() {
    const currentRaw = safeGetItem(STORAGE_KEY);
    const hasCurrentStorage = currentRaw !== null;
    if (hasCurrentStorage) {
      try {
        const parsed = JSON.parse(currentRaw);
        if (parsed && parsed.schemaVersion === 3 && Array.isArray(parsed.habits)) {
          return normalizeLocalData(parsed);
        }
        loadWarning = "Формат новых сохранений HabitFlow неизвестен; текущая копия не будет перезаписана.";
      } catch {
        loadWarning = "Сохранённые данные не удалось прочитать. Исходный файл в браузере не удалён.";
      }
    }

    const previousRaw = safeGetItem(PREVIOUS_STORAGE_KEY);
    const legacyRaw = safeGetItem(LEGACY_STORAGE_KEY);
    const fallbackRaw = previousRaw !== null ? previousRaw : legacyRaw;
    const hasFallbackStorage = fallbackRaw !== null;
    if (hasFallbackStorage) {
      try {
        const parsed = JSON.parse(fallbackRaw);
        if (parsed && Array.isArray(parsed.habits)) {
          if (!loadWarning) loadWarning = "Данные прежней версии перенесены. Создайте свежий JSON-бэкап в настройках.";
          shouldPersistInitialState = !hasCurrentStorage;
          return normalizeLocalData(parsed);
        }
      } catch {
        loadWarning = "Сохранённые данные прежней версии не удалось прочитать.";
      }
    }

    if (!hasCurrentStorage && !hasFallbackStorage) shouldPersistInitialState = true;
    return normalizeLocalData({ habits: [] });
  }

  function saveState() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        schemaVersion: 3,
        updatedAt: new Date().toISOString(),
        habits: state.habits,
        preferences: state.preferences
      }));
      return true;
    } catch {
      return false;
    }
  }

  function saveAndNotify(successMessage) {
    const saved = saveState();
    showToast(saved ? successMessage : "Не удалось сохранить данные в браузере. Освободите место и скачайте бэкап.");
    return saved;
  }

  function applyTheme(theme, persist = true) {
    if (!THEMES.includes(theme)) return;
    document.documentElement.setAttribute("data-theme", theme);
    document.querySelector('meta[name="theme-color"]').setAttribute("content", THEME_COLORS[theme]);
    els.themeSelect.value = theme;
    state.preferences.theme = theme;
    const saved = !persist || saveState();
    try { window.localStorage.setItem(LEGACY_THEME_KEY, theme); } catch { /* Compatibility with version 1 data. */ }
    if (!saved) showToast("Тема изменена, но браузер не смог сохранить настройки.");
    return saved;
  }

  function updateSoundButton() {
    els.soundToggleBtn.textContent = state.preferences.soundEnabled ? "🔊" : "🔇";
    els.soundToggleBtn.title = state.preferences.soundEnabled ? "Звук включён" : "Звук выключен";
    els.soundToggleBtn.setAttribute("aria-label", state.preferences.soundEnabled ? "Выключить звук отметки" : "Включить звук отметки");
    els.soundToggleBtn.setAttribute("aria-pressed", String(state.preferences.soundEnabled));
  }

  function playCheckSound() {
    if (!state.preferences.soundEnabled) return;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtx) audioCtx = new AudioContextClass();
      if (audioCtx.state === "suspended") audioCtx.resume();

      const oscillator = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(580, audioCtx.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(880, audioCtx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.14);
      oscillator.connect(gain);
      gain.connect(audioCtx.destination);
      oscillator.start();
      oscillator.stop(audioCtx.currentTime + 0.15);
    } catch {
      // Audio is optional and may be blocked by browser settings.
    }
  }

  function showToast(message) {
    els.toast.textContent = message;
    els.toast.classList.remove("hidden");
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => els.toast.classList.add("hidden"), 3200);
  }

  function isScheduledForDate(habit, date) {
    if (toDateKey(date) < habit.startDate) return false;
    if (habit.frequency === "daily") return true;
    return Array.isArray(habit.days) && habit.days.includes(date.getDay());
  }

  function previousScheduledDate(habit, date) {
    const cursor = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    for (let i = 0; i < 7; i++) {
      cursor.setDate(cursor.getDate() - 1);
      if (toDateKey(cursor) < habit.startDate) return null;
      if (isScheduledForDate(habit, cursor)) return cursor;
    }
    return cursor;
  }

  function nextScheduledDate(habit, date) {
    const cursor = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    for (let i = 0; i < 7; i++) {
      cursor.setDate(cursor.getDate() + 1);
      if (isScheduledForDate(habit, cursor)) return cursor;
    }
    return cursor;
  }

  function calculateCurrentStreak(habit) {
    const completed = new Set(habit.completedDates);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (toDateKey(today) < habit.startDate) return 0;
    let cursor = new Date(today);

    if (!isScheduledForDate(habit, cursor) || !completed.has(toDateKey(cursor))) {
      cursor = previousScheduledDate(habit, cursor);
    }
    if (!cursor) return 0;

    let streak = 0;
    while (completed.has(toDateKey(cursor)) && streak <= MAX_DATES_PER_HABIT) {
      streak++;
      cursor = previousScheduledDate(habit, cursor);
      if (!cursor) break;
    }
    return streak;
  }

  function calculateBestStreak(habit) {
    const completed = habit.completedDates
      .filter((key) => {
        const date = dateFromKey(key);
        return date && isScheduledForDate(habit, date);
      })
      .sort();
    let current = 0;
    let best = 0;
    let previous = null;

    completed.forEach((key) => {
      const date = dateFromKey(key);
      if (previous && toDateKey(nextScheduledDate(habit, previous)) === key) {
        current++;
      } else {
        current = 1;
      }
      best = Math.max(best, current);
      previous = date;
    });
    return best;
  }

  function getMonthDates(year, month) {
    const daysCount = new Date(year, month + 1, 0).getDate();
    const list = [];
    for (let day = 1; day <= daysCount; day++) {
      const date = new Date(year, month, day);
      list.push({ day, date, key: toDateKey(date) });
    }
    return list;
  }

  function getCurrentWeekDates() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dayOfWeek = today.getDay();
    const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMonday);

    return WEEKDAYS.map((weekday, index) => {
      const date = new Date(monday);
      date.setDate(monday.getDate() + index);
      const key = toDateKey(date);
      return { label: weekday.label, date, key, isToday: key === toDateKey(today), isPast: key < toDateKey(today) };
    });
  }

  function setView(viewName) {
    if (!Object.hasOwn(VIEW_TITLES, viewName)) return;
    activeView = viewName;
    els.viewTitle.textContent = VIEW_TITLES[viewName];
    els.navItems.forEach((button) => {
      const active = button.dataset.view === viewName;
      button.classList.toggle("active", active);
      if (active) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    els.viewPanels.forEach((panel) => panel.classList.toggle("active", panel.id === `view-${viewName}`));
  }

  function renderHeader() {
    const todayFormatted = new Intl.DateTimeFormat("ru-RU", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric"
    }).format(new Date());
    els.currentDate.textContent = todayFormatted;

    const monthLabel = new Intl.DateTimeFormat("ru-RU", { month: "long", year: "numeric" })
      .format(new Date(selectedYear, selectedMonth, 1));
    els.selectedMonthLabel.textContent = monthLabel;
    els.calendarMonthTitle.textContent = monthLabel;
    els.sidebarLimit.textContent = `${state.habits.length} / ${MAX_HABITS}`;
    els.habitLimitBadge.textContent = `${state.habits.length} / ${MAX_HABITS} привычек`;
    const full = state.habits.length >= MAX_HABITS;
    [els.sidebarAddBtn, els.dashAddBtn, els.matrixAddBtn].forEach((button) => {
      button.disabled = full;
      button.title = full ? `Достигнут лимит: ${MAX_HABITS} привычек` : "Добавить привычку";
    });
    els.prevMonthBtn.disabled = selectedYear <= 1900 && selectedMonth === 0;
    els.nextMonthBtn.disabled = selectedYear >= 9999 && selectedMonth === 11;
  }

  function getMonthStats() {
    const currentKey = todayKey();
    const monthDates = getMonthDates(selectedYear, selectedMonth);
    let planned = 0;
    let completed = 0;
    const perDayCount = Object.create(null);
    const perDayPlanned = Object.create(null);
    const perHabitCount = state.habits.map((habit) => ({ habit, count: 0 }));

    monthDates.forEach(({ date, key }) => {
      if (key > currentKey) return;
      let dayDone = 0;
      let dayPlan = 0;
      state.habits.forEach((habit, index) => {
        if (!isScheduledForDate(habit, date)) return;
        dayPlan++;
        planned++;
        if (habit.completedDates.includes(key)) {
          completed++;
          dayDone++;
          perHabitCount[index].count++;
        }
      });
      perDayCount[key] = dayDone;
      perDayPlanned[key] = dayPlan;
    });

    return { monthDates, planned, completed, perDayCount, perDayPlanned, perHabitCount };
  }

  function renderCalendar(monthDates, perDayCount, perDayPlanned) {
    const today = todayKey();
    const firstWeekday = new Date(selectedYear, selectedMonth, 1).getDay();
    const leadingEmpty = firstWeekday === 0 ? 6 : firstWeekday - 1;
    const fragment = document.createDocumentFragment();

    WEEKDAYS.forEach(({ label }) => {
      const heading = document.createElement("div");
      heading.className = "cal-head";
      heading.textContent = label;
      fragment.appendChild(heading);
    });
    for (let i = 0; i < leadingEmpty; i++) {
      const empty = document.createElement("div");
      empty.className = "cal-cell empty";
      empty.setAttribute("aria-hidden", "true");
      fragment.appendChild(empty);
    }

    monthDates.forEach(({ day, key }) => {
      const done = perDayCount[key] || 0;
      const planned = perDayPlanned[key] || 0;
      const ratio = planned === 0 ? 0 : done / planned;
      const level = ratio >= 0.75 && done > 0 ? "level-3" : ratio >= 0.4 && done > 0 ? "level-2" : done > 0 ? "level-1" : "";
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = `cal-cell ${level} ${key === today ? "today" : ""} ${key > today ? "future" : ""} ${key === selectedLogDate ? "selected-day" : ""}`.trim();
      cell.dataset.date = key;
      cell.disabled = key > today;
      cell.textContent = String(day);
      cell.setAttribute("aria-label", key > today
        ? `${day}: будущий день`
        : `Открыть ${key}: выполнено ${done} из ${planned} запланированных`);
      if (key <= today) cell.title = `${key}: ${done} из ${planned} запланированных`;
      fragment.appendChild(cell);
    });
    els.monthCalendar.replaceChildren(fragment);
  }

  function renderDashboard() {
    const currentKey = todayKey();
    const now = new Date();
    const todayHabits = state.habits.filter((habit) => isScheduledForDate(habit, now));
    const todayDone = todayHabits.filter((habit) => habit.completedDates.includes(currentKey)).length;
    const todayPct = todayHabits.length === 0 ? 0 : Math.round((todayDone / todayHabits.length) * 100);
    const { monthDates, planned, completed, perDayCount, perDayPlanned, perHabitCount } = getMonthStats();
    const monthPct = planned === 0 ? 0 : Math.min(100, Math.round((completed / planned) * 100));
    const bestStreak = state.habits.reduce((max, habit) => Math.max(max, calculateBestStreak(habit)), 0);

    els.kpiToday.textContent = `${todayPct}%`;
    els.kpiTodaySub.textContent = `${todayDone} из ${todayHabits.length}`;
    els.kpiMonth.textContent = String(completed);
    els.kpiMonthSub.textContent = `из ${planned} по плану`;
    els.kpiStreak.textContent = `${bestStreak} дн.`;
    els.kpiCount.textContent = `${state.habits.length} / ${MAX_HABITS}`;

    const radius = 62;
    const circumference = 2 * Math.PI * radius;
    els.monthDonutArc.style.strokeDasharray = String(circumference);
    els.monthDonutArc.style.strokeDashoffset = String(circumference * (1 - monthPct / 100));
    els.monthDonutPercent.textContent = `${monthPct}%`;
    els.monthPlanSub.textContent = `${completed} / ${planned}`;
    renderCalendar(monthDates, perDayCount, perDayPlanned);

    if (todayHabits.length === 0) {
      els.dashboardTodayList.innerHTML = "";
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "На сегодня привычек нет. Нажмите «+ Добавить».";
      els.dashboardTodayList.appendChild(empty);
    } else {
      els.dashboardTodayList.innerHTML = "";
      todayHabits.forEach((habit) => {
        const isDone = habit.completedDates.includes(currentKey);
        const row = document.createElement("div");
        row.className = `dash-today-item${isDone ? " done" : ""}`;
        row.style.setProperty("--habit-color", habit.color);
        const left = document.createElement("div");
        left.className = "dash-today-left";
        const checkWrap = document.createElement("div");
        checkWrap.className = "check-wrap";
        const button = document.createElement("button");
        button.className = `check-btn${isDone ? " checked" : ""}`;
        button.type = "button";
        button.dataset.action = "toggle";
        button.dataset.id = habit.id;
        button.setAttribute("aria-label", `${isDone ? "Снять отметку" : "Отметить"}: ${habit.name}`);
        button.setAttribute("aria-pressed", String(isDone));
        button.textContent = isDone ? "✓" : "";
        checkWrap.appendChild(button);
        const emoji = document.createElement("span");
        emoji.setAttribute("aria-hidden", "true");
        emoji.textContent = habit.emoji;
        const name = document.createElement("span");
        name.className = "dash-today-name";
        name.textContent = habit.name;
        left.append(checkWrap, emoji, name);
        const streak = document.createElement("span");
        streak.className = "streak-pill";
        streak.textContent = `🔥 ${calculateCurrentStreak(habit)}`;
        row.append(left, streak);
        els.dashboardTodayList.appendChild(row);
      });
    }

    renderBreakdownChart(perHabitCount);
  }

  function renderBreakdownChart(perHabitCount) {
    const activeItems = perHabitCount.filter((item) => item.count > 0);
    const total = activeItems.reduce((sum, item) => sum + item.count, 0);
    const svgNS = "http://www.w3.org/2000/svg";
    const track = document.createElementNS(svgNS, "circle");
    track.setAttribute("class", "donut-track");
    track.setAttribute("cx", "80");
    track.setAttribute("cy", "80");
    track.setAttribute("r", "56");
    els.breakdownSvg.replaceChildren(track);
    els.breakdownLegend.replaceChildren();

    if (total === 0) {
      const empty = document.createElement("div");
      empty.className = "panel-hint";
      empty.textContent = "Отметьте привычки в этом месяце, чтобы увидеть распределение.";
      els.breakdownLegend.appendChild(empty);
      return;
    }

    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;
    activeItems.forEach((item) => {
      const segment = document.createElementNS(svgNS, "circle");
      const dash = (item.count / total) * circumference;
      segment.setAttribute("cx", "80");
      segment.setAttribute("cy", "80");
      segment.setAttribute("r", String(radius));
      segment.setAttribute("fill", "none");
      segment.setAttribute("stroke", item.habit.color);
      segment.setAttribute("stroke-width", "20");
      segment.setAttribute("stroke-dasharray", `${dash} ${circumference}`);
      segment.setAttribute("stroke-dashoffset", String(-offset));
      els.breakdownSvg.appendChild(segment);
      offset += dash;
    });

    [...activeItems].sort((a, b) => b.count - a.count).forEach((item) => {
      const row = document.createElement("div");
      row.className = "legend-row";
      const name = document.createElement("span");
      name.className = "legend-name";
      const swatch = document.createElement("span");
      swatch.className = "legend-swatch";
      swatch.style.backgroundColor = item.habit.color;
      swatch.setAttribute("aria-hidden", "true");
      const text = document.createElement("span");
      text.className = "legend-text";
      text.textContent = `${item.habit.emoji} ${item.habit.name}`;
      const percent = document.createElement("strong");
      percent.textContent = `${Math.round((item.count / total) * 100)}%`;
      name.append(swatch, text);
      row.append(name, percent);
      els.breakdownLegend.appendChild(row);
    });
  }

  function renderDayDetails() {
    const date = dateFromKey(selectedLogDate);
    if (!date) return;
    const formatter = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    els.dayDetailTitle.textContent = formatter.format(date);
    els.dayDetailList.replaceChildren();

    const activeHabits = state.habits.filter((habit) => selectedLogDate >= habit.startDate);
    const plannedHabits = activeHabits.filter((habit) => isScheduledForDate(habit, date));
    const completedCount = dayDraft.filter((entry) => entry.scheduled && entry.completed).length;
    els.dayDetailSummary.textContent = plannedHabits.length
      ? `Выполнено: ${completedCount} из ${plannedHabits.length} запланированных привычек`
      : "На этот день привычки не запланированы.";

    if (!activeHabits.length) {
      const empty = document.createElement("p");
      empty.className = "empty-state day-empty-state";
      empty.textContent = "На эту дату привычки ещё не были созданы.";
      els.dayDetailList.appendChild(empty);
      return;
    }

    dayDraft.forEach((entry, index) => {
      const card = document.createElement("article");
      card.className = "day-entry-card";
      card.style.setProperty("--habit-color", entry.habit.color);
      const header = document.createElement("div");
      header.className = "day-entry-header";
      const identity = document.createElement("div");
      identity.className = "day-entry-identity";
      const emoji = document.createElement("span");
      emoji.setAttribute("aria-hidden", "true");
      emoji.textContent = entry.habit.emoji;
      const name = document.createElement("strong");
      name.textContent = entry.habit.name;
      identity.append(emoji, name);
      const status = document.createElement("span");
      status.className = entry.scheduled ? "day-entry-status" : "day-entry-status unscheduled-status";
      status.textContent = entry.scheduled ? "По плану" : "Не запланировано";
      header.append(identity, status);

      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = `day-entry-toggle${entry.completed ? " is-complete" : ""}`;
      toggle.dataset.action = "day-toggle";
      toggle.dataset.index = String(index);
      toggle.setAttribute("aria-pressed", String(entry.completed));
      toggle.disabled = !entry.scheduled && !entry.completed;
      toggle.textContent = entry.completed ? "✓ Выполнено" : "Отметить выполнение";

      const noteLabel = document.createElement("label");
      noteLabel.className = "day-entry-field";
      const noteCaption = document.createElement("span");
      noteCaption.textContent = "Что сделал(а)?";
      const note = document.createElement("textarea");
      note.rows = 2;
      note.maxLength = 500;
      note.value = entry.note;
      note.placeholder = "Например: 20 повторений, 15 минут бега…";
      note.dataset.action = "day-note";
      note.dataset.index = String(index);
      noteLabel.append(noteCaption, note);

      const resultLabel = document.createElement("label");
      resultLabel.className = "day-entry-field";
      const resultCaption = document.createElement("span");
      resultCaption.textContent = "Результат";
      const result = document.createElement("input");
      result.type = "text";
      result.maxLength = 200;
      result.value = entry.result;
      result.placeholder = "Например: 20 раз, 30 минут";
      result.dataset.action = "day-result";
      result.dataset.index = String(index);
      resultLabel.append(resultCaption, result);

      card.append(header, toggle, noteLabel, resultLabel);
      els.dayDetailList.appendChild(card);
    });
  }

  function openDayDetails(dateKey, trigger = document.activeElement) {
    if (!dateFromKey(dateKey) || dateKey > todayKey()) return;
    selectedLogDate = dateKey;
    dayReturnFocus = trigger;
    dayDetailsDirty = false;
    dayDraft = state.habits
      .filter((habit) => dateKey >= habit.startDate)
      .map((habit) => ({
        habit,
        scheduled: isScheduledForDate(habit, dateFromKey(dateKey)),
        completed: habit.completedDates.includes(dateKey),
        note: habit.dailyEntries[dateKey]?.note || "",
        result: habit.dailyEntries[dateKey]?.result || ""
      }));
    renderDayDetails();
    els.dayDetailModal.classList.remove("hidden");
    els.dayDetailCloseBtn.focus();
    renderDashboard();
  }

  function closeDayDetails(force = false) {
    if (els.dayDetailModal.classList.contains("hidden")) return;
    if (!force && dayDetailsDirty && !window.confirm("Есть несохранённые изменения. Закрыть без сохранения?")) return;
    els.dayDetailModal.classList.add("hidden");
    dayDraft = [];
    dayDetailsDirty = false;
    const trigger = dayReturnFocus;
    dayReturnFocus = null;
    if (trigger && trigger.isConnected && !trigger.disabled) trigger.focus();
    else restoreDayDetailFocus(selectedLogDate);
  }

  function restoreDayDetailFocus(dateKey) {
    if (activeView === "dashboard" && dateKey.slice(0, 7) === `${selectedYear}-${String(selectedMonth + 1).padStart(2, "0")}`) {
      const dayButton = Array.from(els.monthCalendar.querySelectorAll("button[data-date]"))
        .find((button) => button.dataset.date === dateKey);
      if (dayButton) {
        dayButton.focus();
        return;
      }
    }
    if (activeView === "today") {
      els.todayDetailsBtn.focus();
      return;
    }
    els.viewTitle.focus();
  }

  let dayDetailsDirty = false;

  function saveDayDetails() {
    const dateKey = selectedLogDate;
    dayDraft.forEach((entry) => {
      const habit = state.habits.find((item) => item.id === entry.habit.id);
      if (!habit) return;
      const completedIndex = habit.completedDates.indexOf(dateKey);
      if (entry.completed && completedIndex === -1) habit.completedDates.push(dateKey);
      if (!entry.completed && completedIndex !== -1) habit.completedDates.splice(completedIndex, 1);
      habit.completedDates.sort();

      habit.dailyEntries[dateKey] = { note: entry.note.trim(), result: entry.result.trim() };
      if (!habit.dailyEntries[dateKey].note && !habit.dailyEntries[dateKey].result) delete habit.dailyEntries[dateKey];
    });
    const saved = saveState();
    const savedDate = selectedLogDate;
    closeDayDetails(true);
    render();
    restoreDayDetailFocus(savedDate);
    showToast(saved ? "Записи за день сохранены" : "Не удалось сохранить записи в браузере.");
  }

  function updateDayDraftFromEvent(event) {
    const control = event.target.closest("[data-action='day-note'], [data-action='day-result']");
    if (!control) return;
    const entry = dayDraft[Number(control.dataset.index)];
    if (!entry) return;
    if (control.dataset.action === "day-note") entry.note = control.value;
    else entry.result = control.value;
    dayDetailsDirty = true;
  }

  function renderMatrix() {
    if (state.habits.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Пока нет привычек для отображения в матрице. Добавьте первую привычку!";
      els.matrixWrapper.replaceChildren(empty);
      return;
    }

    const currentKey = todayKey();
    const monthDates = getMonthDates(selectedYear, selectedMonth);
    const table = document.createElement("table");
    table.className = "matrix-table";
    const thead = document.createElement("thead");
    const headerRow = document.createElement("tr");
    const habitHeading = document.createElement("th");
    habitHeading.className = "matrix-habit-col";
    habitHeading.scope = "col";
    habitHeading.textContent = "Привычка";
    headerRow.appendChild(habitHeading);

    monthDates.forEach(({ day, key }) => {
      const heading = document.createElement("th");
      heading.scope = "col";
      heading.className = key === currentKey ? "today-col" : "";
      heading.textContent = String(day);
      headerRow.appendChild(heading);
    });
    const rateHeading = document.createElement("th");
    rateHeading.className = "matrix-rate-col";
    rateHeading.scope = "col";
    rateHeading.textContent = "%";
    rateHeading.setAttribute("aria-label", "Выполнение по плану");
    headerRow.appendChild(rateHeading);
    thead.appendChild(headerRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    state.habits.forEach((habit) => {
      const completed = new Set(habit.completedDates);
      let scheduledSoFar = 0;
      let doneSoFar = 0;
      const row = document.createElement("tr");
      row.style.setProperty("--habit-color", habit.color);
      const nameCell = document.createElement("td");
      nameCell.className = "matrix-habit-col";
      nameCell.textContent = `${habit.emoji} ${habit.name}`;
      row.appendChild(nameCell);

      monthDates.forEach(({ date, key }) => {
        const isScheduled = isScheduledForDate(habit, date);
        const outsideActivePeriod = key < habit.startDate;
        const isFuture = key > currentKey;
        const isUnavailable = isFuture || outsideActivePeriod;
        const isDone = completed.has(key);
        if (!isFuture && isScheduled) {
          scheduledSoFar++;
          if (isDone) doneSoFar++;
        }

        const cell = document.createElement("td");
        if (key === currentKey) cell.className = "today-col";
        const button = document.createElement("button");
        button.type = "button";
        button.className = `matrix-dot${isDone ? " done" : ""}${!isScheduled ? " unscheduled" : ""}`;
        button.dataset.action = "toggle-date";
        button.dataset.id = habit.id;
        button.dataset.date = key;
        button.disabled = isUnavailable;
        button.title = outsideActivePeriod
          ? `${habit.name} — ${key} (привычка ещё не была создана)`
          : `${habit.name} — ${key}${isScheduled ? "" : " (не запланировано)"}`;
        button.setAttribute("aria-label", outsideActivePeriod
          ? `${habit.name}, ${key}: привычка ещё не была создана`
          : `${habit.name}, ${key}: ${isDone ? "выполнено" : "не выполнено"}${isScheduled ? "" : ", день не запланирован"}`);
        button.setAttribute("aria-pressed", String(isDone));
        button.textContent = isDone ? "✓" : "";
        cell.appendChild(button);
        row.appendChild(cell);
      });

      const rate = scheduledSoFar === 0 ? 0 : Math.min(100, Math.round((doneSoFar / scheduledSoFar) * 100));
      const rateCell = document.createElement("td");
      rateCell.className = "matrix-rate-col";
      rateCell.textContent = `${rate}%`;
      row.appendChild(rateCell);
      tbody.appendChild(row);
    });

    table.appendChild(tbody);
    els.matrixWrapper.replaceChildren(table);
  }

  function renderTodayView() {
    const now = new Date();
    const currentKey = todayKey();
    const weekDates = getCurrentWeekDates();
    const todayHabits = state.habits.filter((habit) => isScheduledForDate(habit, now));
    const doneCount = todayHabits.filter((habit) => habit.completedDates.includes(currentKey)).length;
    const percent = todayHabits.length === 0 ? 0 : Math.round((doneCount / todayHabits.length) * 100);

    els.progressText.textContent = todayHabits.length === 0
      ? "На сегодня привычек нет"
      : `Выполнено ${doneCount} из ${todayHabits.length}`;
    els.progressPercent.textContent = `${percent}%`;
    els.progressFill.style.width = `${percent}%`;
    els.progressTrack.setAttribute("aria-valuenow", String(percent));
    els.progressTrack.setAttribute("aria-valuetext", `${percent}%`);
    els.tabToday.classList.toggle("active", activeTab === "today");
    els.tabAll.classList.toggle("active", activeTab === "all");
    els.tabToday.setAttribute("aria-selected", String(activeTab === "today"));
    els.tabAll.setAttribute("aria-selected", String(activeTab === "all"));
    els.tabToday.tabIndex = activeTab === "today" ? 0 : -1;
    els.tabAll.tabIndex = activeTab === "all" ? 0 : -1;
    els.habitsList.setAttribute("aria-labelledby", activeTab === "today" ? "tabToday" : "tabAll");

    const visibleHabits = activeTab === "today" ? todayHabits : state.habits;
    els.habitsList.replaceChildren();
    if (visibleHabits.length === 0) {
      const empty = document.createElement("div");
      empty.className = "panel-card empty-state";
      empty.textContent = state.habits.length === 0
        ? "Пока нет привычек. Добавьте первую кнопкой в меню или клавишей N."
        : "На сегодня привычек нет. Посмотрите все привычки или добавьте новую.";
      els.habitsList.appendChild(empty);
      return;
    }

    visibleHabits.forEach((habit, index) => {
      const completed = new Set(habit.completedDates);
      const scheduledToday = isScheduledForDate(habit, now);
      const isDoneToday = completed.has(currentKey);
      const currentStreak = calculateCurrentStreak(habit);
      const frequencyLabel = habit.frequency === "daily"
        ? "Каждый день"
        : WEEKDAYS.filter((weekday) => habit.days.includes(weekday.day)).map((weekday) => weekday.label).join(", ");
      const card = document.createElement("article");
      card.className = `habit-card${isDoneToday ? " completed" : ""}`;
      card.style.setProperty("--habit-color", habit.color);
      card.style.animationDelay = `${Math.min(index * 45, 225)}ms`;

      const top = document.createElement("div");
      top.className = "habit-top";
      const main = document.createElement("div");
      main.className = "habit-main";
      const checkWrap = document.createElement("div");
      checkWrap.className = "check-wrap";
      const checkButton = document.createElement("button");
      checkButton.className = `check-btn${isDoneToday ? " checked" : ""}`;
      checkButton.type = "button";
      checkButton.dataset.action = "toggle";
      checkButton.dataset.id = habit.id;
      checkButton.disabled = !scheduledToday;
      checkButton.title = scheduledToday ? "Отметить выполнение" : "Не запланировано на сегодня";
      checkButton.setAttribute("aria-label", `${isDoneToday ? "Снять отметку" : "Отметить"}: ${habit.name}`);
      checkButton.setAttribute("aria-pressed", String(isDoneToday));
      checkButton.textContent = isDoneToday ? "✓" : "";
      checkWrap.appendChild(checkButton);

      const emoji = document.createElement("span");
      emoji.className = "habit-emoji";
      emoji.setAttribute("aria-hidden", "true");
      emoji.textContent = habit.emoji;
      const info = document.createElement("div");
      info.className = "habit-info";
      const name = document.createElement("div");
      name.className = "habit-name";
      name.textContent = habit.name;
      const meta = document.createElement("div");
      meta.className = "habit-meta";
      const streak = document.createElement("span");
      streak.className = "streak-pill";
      streak.textContent = `🔥 ${currentStreak} дн.`;
      const schedule = document.createElement("span");
      schedule.textContent = `${frequencyLabel}${habit.reminder ? ` • ⏰ ${habit.reminder}` : ""}`;
      meta.append(streak, schedule);
      info.append(name, meta);
      main.append(checkWrap, emoji, info);

      const actions = document.createElement("div");
      actions.className = "habit-actions";
      const edit = document.createElement("button");
      edit.className = "small-icon-btn";
      edit.type = "button";
      edit.dataset.action = "edit";
      edit.dataset.id = habit.id;
      edit.title = "Редактировать";
      edit.setAttribute("aria-label", `Редактировать: ${habit.name}`);
      edit.textContent = "✎";
      const remove = document.createElement("button");
      remove.className = "small-icon-btn delete";
      remove.type = "button";
      remove.dataset.action = "delete";
      remove.dataset.id = habit.id;
      remove.title = "Удалить";
      remove.setAttribute("aria-label", `Удалить: ${habit.name}`);
      remove.textContent = "🗑";
      actions.append(edit, remove);
      top.append(main, actions);

      const weekStrip = document.createElement("div");
      weekStrip.className = "week-strip";
      weekStrip.setAttribute("aria-label", "Выполнение за текущую неделю");
      weekDates.forEach((weekday) => {
        const done = completed.has(weekday.key);
        const missed = !done && weekday.isPast && isScheduledForDate(habit, weekday.date);
        const day = document.createElement("div");
        day.className = ["week-day", weekday.isToday ? "today" : "", done ? "done" : "", missed ? "missed" : ""]
          .filter(Boolean).join(" ");
        const scheduled = isScheduledForDate(habit, weekday.date);
        const status = !scheduled
          ? (done ? "есть отметка, день не запланирован" : "не запланировано")
          : done
            ? "выполнено"
            : missed
              ? "пропущено"
              : weekday.isToday
                ? "сегодня, ещё не отмечено"
                : "будущий день";
        day.setAttribute("role", "img");
        day.setAttribute("aria-label", `${weekday.key}: ${status}`);
        day.title = `${weekday.key} — ${status}`;
        const label = document.createElement("span");
        label.textContent = weekday.label;
        const dot = document.createElement("span");
        dot.className = "week-dot";
        dot.setAttribute("aria-hidden", "true");
        day.append(label, dot);
        weekStrip.appendChild(day);
      });

      card.append(top, weekStrip);
      els.habitsList.appendChild(card);
    });
  }

  function render() {
    renderHeader();
    renderDashboard();
    renderMatrix();
    renderTodayView();
    updateSoundButton();
    lastRenderedDate = todayKey();
  }

  function spawnSparkles(button) {
    const wrap = button.closest(".check-wrap");
    if (!wrap || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const angles = [0, 60, 120, 180, 240, 300];
    angles.forEach((degree) => {
      const radians = (degree * Math.PI) / 180;
      const distance = 20 + Math.random() * 8;
      const dot = document.createElement("span");
      dot.className = "sparkle";
      dot.setAttribute("aria-hidden", "true");
      dot.style.setProperty("--tx", `${Math.cos(radians) * distance}px`);
      dot.style.setProperty("--ty", `${Math.sin(radians) * distance}px`);
      wrap.appendChild(dot);
      setTimeout(() => dot.remove(), 600);
    });
  }

  function toggleHabitDate(id, dateKey, button = null) {
    if (!dateFromKey(dateKey) || dateKey > todayKey()) return;
    const habit = state.habits.find((item) => item.id === id);
    if (!habit || dateKey < habit.startDate) return;
    const shouldRestoreFocus = button && document.activeElement === button;
    const existingIndex = habit.completedDates.indexOf(dateKey);
    const completing = existingIndex === -1;
    if (completing) {
      habit.completedDates.push(dateKey);
      habit.completedDates.sort();
      playCheckSound();
      if (button) spawnSparkles(button);
    } else {
      habit.completedDates.splice(existingIndex, 1);
    }
    saveAndNotify(completing ? "Выполнение отмечено" : "Отметка снята");
    render();
    if (shouldRestoreFocus) {
      const root = activeView === "matrix" ? els.matrixWrapper : activeView === "today" ? els.habitsList : els.dashboardTodayList;
      const replacement = Array.from(root.querySelectorAll("button[data-action]"))
        .find((candidate) => candidate.dataset.id === id && (candidate.dataset.date == null || candidate.dataset.date === dateKey));
      replacement?.focus();
    }
  }

  function renderPickers(focusSelection = null) {
    els.emojiPicker.replaceChildren();
    EMOJIS.forEach((emoji) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `emoji-option${emoji === selectedEmoji ? " selected" : ""}`;
      button.textContent = emoji;
      button.dataset.pickerValue = emoji;
      button.setAttribute("aria-label", `Иконка ${emoji}`);
      button.setAttribute("aria-pressed", String(emoji === selectedEmoji));
      button.addEventListener("click", () => {
        selectedEmoji = emoji;
        renderPickers({ kind: "emoji", value: emoji });
      });
      els.emojiPicker.appendChild(button);
    });

    els.colorPicker.replaceChildren();
    COLORS.forEach((color) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `color-option${color === selectedColor ? " selected" : ""}`;
      button.style.backgroundColor = color;
      button.dataset.pickerValue = color;
      button.setAttribute("aria-label", `Цвет ${color}`);
      button.setAttribute("aria-pressed", String(color === selectedColor));
      button.addEventListener("click", () => {
        selectedColor = color;
        renderPickers({ kind: "color", value: color });
      });
      els.colorPicker.appendChild(button);
    });

    if (focusSelection) {
      const picker = focusSelection.kind === "emoji" ? els.emojiPicker : els.colorPicker;
      const selected = Array.from(picker.querySelectorAll("button"))
        .find((button) => button.dataset.pickerValue === focusSelection.value);
      selected?.focus();
    }
  }

  function openModal(habit = null, trigger = document.activeElement) {
    if (!habit && state.habits.length >= MAX_HABITS) {
      showToast(`Достигнут лимит: можно добавить максимум ${MAX_HABITS} привычек.`);
      return;
    }

    modalReturnFocus = trigger;
    els.modalTitle.textContent = habit ? "Редактировать привычку" : "Новая привычка";
    els.habitIdInput.value = habit ? habit.id : "";
    els.habitNameInput.value = habit ? habit.name : "";
    selectedEmoji = habit ? habit.emoji : EMOJIS[0];
    selectedColor = habit ? habit.color : COLORS[0];
    els.reminderInput.value = habit ? habit.reminder : "";

    const frequency = habit ? habit.frequency : "daily";
    const frequencyRadio = els.habitForm.querySelector(`input[name="frequency"][value="${frequency}"]`);
    if (frequencyRadio) frequencyRadio.checked = true;
    els.daysPicker.classList.toggle("hidden", frequency === "daily");
    const activeDays = habit ? habit.days : [1, 2, 3, 4, 5];
    els.daysPicker.querySelectorAll("input[type='checkbox']").forEach((checkbox) => {
      checkbox.checked = activeDays.includes(Number(checkbox.value));
    });

    renderPickers();
    els.habitModal.classList.remove("hidden");
    els.habitNameInput.focus();
  }

  function closeModal(restoreFocus = true) {
    if (els.habitModal.classList.contains("hidden")) return;
    els.habitModal.classList.add("hidden");
    if (restoreFocus && modalReturnFocus && typeof modalReturnFocus.focus === "function" && modalReturnFocus.isConnected) {
      modalReturnFocus.focus();
    }
    modalReturnFocus = null;
  }

  function restoreFocusAfterSubmit(trigger, habitId) {
    if (trigger && trigger !== document.body && trigger !== document.documentElement && trigger.isConnected && !trigger.disabled) {
      trigger.focus();
      return;
    }
    if (habitId) {
      const editButton = Array.from(els.habitsList.querySelectorAll("button[data-action='edit']"))
        .find((button) => button.dataset.id === habitId);
      if (editButton) {
        editButton.focus();
        return;
      }
    }
    els.viewTitle.focus();
  }

  function requestReminderPermission() {
    if (!("Notification" in window) || Notification.permission !== "default") return;
    try {
      const result = Notification.requestPermission();
      if (result && typeof result.catch === "function") result.catch(() => {});
    } catch {
      // Reminder permission is optional; the rest of the form still saves.
    }
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    const name = els.habitNameInput.value.trim();
    if (!name || name.length > 50) {
      els.habitNameInput.setCustomValidity("Введите название длиной от 1 до 50 символов.");
      els.habitNameInput.reportValidity();
      els.habitNameInput.setCustomValidity("");
      return;
    }

    const id = els.habitIdInput.value;
    if (!id && state.habits.length >= MAX_HABITS) {
      showToast(`Достигнут лимит: можно добавить максимум ${MAX_HABITS} привычек.`);
      closeModal();
      return;
    }
    const selectedFrequency = els.habitForm.querySelector('input[name="frequency"]:checked');
    const frequency = selectedFrequency ? selectedFrequency.value : "daily";
    const days = Array.from(els.daysPicker.querySelectorAll("input:checked"), (checkbox) => Number(checkbox.value));
    if (frequency === "custom" && days.length === 0) {
      showToast("Выберите хотя бы один день недели.");
      return;
    }

    const reminder = els.reminderInput.value || "";
    if (reminder) requestReminderPermission();
    if (id) {
      const target = state.habits.find((habit) => habit.id === id);
      if (!target) {
        showToast("Эта привычка больше не найдена.");
        closeModal();
        render();
        return;
      }
      target.name = name;
      target.emoji = selectedEmoji;
      target.color = selectedColor;
      target.frequency = frequency;
      target.days = days;
      target.reminder = reminder;
    } else {
      state.habits.push({
        id: makeId(),
        name,
        emoji: selectedEmoji,
        color: selectedColor,
        frequency,
        days,
        reminder,
        startDate: todayKey(),
        completedDates: [],
        dailyEntries: Object.create(null)
      });
    }

    const saved = saveState();
    const returnFocus = modalReturnFocus;
    closeModal(false);
    render();
    restoreFocusAfterSubmit(returnFocus, id);
    showToast(saved ? (id ? "Привычка обновлена" : "Привычка добавлена") : "Не удалось сохранить данные в браузере.");
  }

  function deleteHabit(id) {
    const habit = state.habits.find((item) => item.id === id);
    if (!habit) return;
    if (!window.confirm(`Удалить «${habit.name}» и всю историю её отметок? Это действие нельзя отменить.`)) return;
    state.habits = state.habits.filter((item) => item.id !== id);
    saveAndNotify("Привычка и её история удалены");
    render();
  }

  function makeDemoHistory(probability, scheduledDays = null) {
    const today = new Date();
    const dates = [];
    for (let offset = 0; offset < 18; offset++) {
      const date = new Date(today);
      date.setDate(today.getDate() - offset);
      const scheduled = !scheduledDays || scheduledDays.includes(date.getDay());
      if (date.getMonth() === today.getMonth() && scheduled && Math.random() < probability) dates.push(toDateKey(date));
    }
    return dates.sort();
  }

  function loadDemoData() {
    if (state.habits.length && !window.confirm("Демо-примеры заменят текущий список привычек и историю. Продолжить?")) return;
    const today = new Date();
    state.habits = [
      { id: "demo-1", name: "Утренняя зарядка 15 мин", emoji: "🏃", color: "#4f46e5", frequency: "daily", days: [1, 2, 3, 4, 5, 6, 0], reminder: "", startDate: toDateKey(new Date(today.getFullYear(), today.getMonth(), 1)), completedDates: makeDemoHistory(0.8), dailyEntries: Object.create(null) },
      { id: "demo-2", name: "Чтение книги 20 стр.", emoji: "📚", color: "#10b981", frequency: "daily", days: [1, 2, 3, 4, 5, 6, 0], reminder: "", startDate: toDateKey(new Date(today.getFullYear(), today.getMonth(), 1)), completedDates: makeDemoHistory(0.7), dailyEntries: Object.create(null) },
      { id: "demo-3", name: "Пить 2 л воды", emoji: "💧", color: "#06b6d4", frequency: "daily", days: [1, 2, 3, 4, 5, 6, 0], reminder: "", startDate: toDateKey(new Date(today.getFullYear(), today.getMonth(), 1)), completedDates: makeDemoHistory(0.85), dailyEntries: Object.create(null) },
      { id: "demo-4", name: "Практика кода / алгоритмы", emoji: "💻", color: "#f59e0b", frequency: "custom", days: [1, 2, 3, 4, 5], reminder: "", startDate: toDateKey(new Date(today.getFullYear(), today.getMonth(), 1)), completedDates: makeDemoHistory(0.65, [1, 2, 3, 4, 5]), dailyEntries: Object.create(null) }
    ];
    selectedYear = today.getFullYear();
    selectedMonth = today.getMonth();
    const saved = saveState();
    render();
    setView("dashboard");
    showToast(saved ? "Демо-данные загружены" : "Не удалось сохранить демо-данные в браузере.");
  }

  function createBackup() {
    return {
      app: "HabitFlow Pro",
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      habits: state.habits.map((habit) => ({
        id: habit.id,
        name: habit.name,
        emoji: habit.emoji,
        color: habit.color,
        frequency: habit.frequency,
        days: [...habit.days],
        reminder: habit.reminder,
        startDate: habit.startDate,
        completedDates: [...habit.completedDates],
        dailyEntries: { ...habit.dailyEntries }
      })),
      preferences: { ...state.preferences }
    };
  }

  function exportJson() {
    try {
      const blob = new Blob([JSON.stringify(createBackup())], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `habitflow-backup-${todayKey()}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Резервная копия сохранена");
    } catch {
      showToast("Не удалось создать JSON-файл.");
    }
  }

  function normalizeBackup(parsed) {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.habits)) {
      throw new Error("В файле не найден список привычек.");
    }
    const schemaVersion = parsed.schemaVersion == null ? 1 : parsed.schemaVersion;
    if (![1, 2, 3].includes(schemaVersion)) throw new Error("Эта версия резервной копии не поддерживается.");
    const legacy = schemaVersion < 3;
    if (parsed.habits.length > MAX_HABITS) throw new Error(`В файле больше ${MAX_HABITS} привычек. Текущие данные не изменены.`);

    const habits = parsed.habits.map((habit) => normalizeHabit(habit, true, legacy, legacy));
    const ids = new Set();
    habits.forEach((habit) => {
      if (ids.has(habit.id)) throw new Error("В файле повторяется ID привычки.");
      ids.add(habit.id);
    });

    let preferences = { ...state.preferences };
    if (schemaVersion >= 2) {
      const rawPreferences = parsed.preferences;
      if (!rawPreferences || typeof rawPreferences !== "object" || Array.isArray(rawPreferences)) {
        throw new Error("В файле отсутствуют настройки темы и звука.");
      }
      if (!THEMES.includes(rawPreferences.theme) || typeof rawPreferences.soundEnabled !== "boolean") {
        throw new Error("В файле есть некорректные настройки темы или звука.");
      }
      preferences = { theme: rawPreferences.theme, soundEnabled: rawPreferences.soundEnabled };
    }
    return { habits, preferences };
  }

  function importJson(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      showToast("Файл больше 2 МБ и не был импортирован.");
      event.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      showToast("Не удалось прочитать выбранный файл.");
      event.target.value = "";
    };
    reader.onload = () => {
      try {
        const text = String(reader.result || "").replace(/^\uFEFF/, "");
        const parsed = JSON.parse(text);
        const imported = normalizeBackup(parsed);
        const schemaVersion = parsed.schemaVersion == null ? 1 : parsed.schemaVersion;
        const message = schemaVersion === 1
          ? "Этот файл старого формата. Его данные и история будут перенесены и заменят текущие. Продолжить?"
          : "Импорт заменит все текущие привычки, историю, тему и настройки звука. Продолжить?";
        if (!window.confirm(message)) return;
        state = imported;
        applyTheme(state.preferences.theme, false);
        try { window.localStorage.setItem(LEGACY_SOUND_KEY, state.preferences.soundEnabled ? "on" : "off"); } catch { /* Compatibility with version 1 data. */ }
        updateSoundButton();
        const saved = saveState();
        render();
        showToast(saved ? "Данные и настройки импортированы" : "Импорт выполнен, но браузер не смог сохранить данные.");
      } catch (error) {
        showToast(error instanceof SyntaxError ? "Ошибка: файл не является корректным JSON." : (error.message || "Ошибка формата резервной копии."));
      } finally {
        event.target.value = "";
      }
    };
    reader.readAsText(file);
  }

  function checkReminders() {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    const current = new Date();
    const time = `${String(current.getHours()).padStart(2, "0")}:${String(current.getMinutes()).padStart(2, "0")}`;
    const minuteKey = `${toDateKey(current)}-${time}`;
    if (minuteKey === lastNotifiedMinute) return;
    lastNotifiedMinute = minuteKey;

    state.habits.forEach((habit) => {
      if (habit.reminder !== time || !isScheduledForDate(habit, current) || habit.completedDates.includes(toDateKey(current))) return;
      try {
        new Notification("HabitFlow: время привычки", { body: `${habit.emoji} ${habit.name}` });
      } catch {
        // Browser notifications may be disabled while the page is open.
      }
    });
  }

  function moveMonth(offset) {
    const next = new Date(selectedYear, selectedMonth + offset, 1);
    if (next.getFullYear() < 1900 || next.getFullYear() > 9999) return;
    selectedYear = next.getFullYear();
    selectedMonth = next.getMonth();
    render();
  }

  function scheduleDailyRefresh() {
    clearTimeout(dailyRefreshTimer);
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 2);
    dailyRefreshTimer = setTimeout(() => {
      render();
      checkReminders();
      scheduleDailyRefresh();
    }, Math.max(1000, nextMidnight.getTime() - now.getTime()));
  }

  function getOpenDialog() {
    return !els.dayDetailModal.classList.contains("hidden")
      ? els.dayDetailModal
      : !els.habitModal.classList.contains("hidden")
        ? els.habitModal
        : null;
  }

  function focusableModalElements(dialog = getOpenDialog()) {
    if (!dialog) return [];
    return Array.from(dialog.querySelectorAll(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((element) => element.offsetParent !== null);
  }

  // Navigation and global controls
  els.navItems.forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
  els.kpiCards.forEach((card) => {
    const openTarget = () => setView(card.dataset.targetView);
    card.addEventListener("click", openTarget);
    card.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      openTarget();
    });
  });
  els.prevMonthBtn.addEventListener("click", () => moveMonth(-1));
  els.nextMonthBtn.addEventListener("click", () => moveMonth(1));
  els.themeSelect.addEventListener("change", (event) => applyTheme(event.target.value));
  els.soundToggleBtn.addEventListener("click", () => {
    state.preferences.soundEnabled = !state.preferences.soundEnabled;
    const saved = saveState();
    try { window.localStorage.setItem(LEGACY_SOUND_KEY, state.preferences.soundEnabled ? "on" : "off"); } catch { /* Compatibility with version 1 data. */ }
    updateSoundButton();
    if (state.preferences.soundEnabled) playCheckSound();
    if (!saved) showToast("Не удалось сохранить настройку звука.");
  });

  [els.sidebarAddBtn, els.dashAddBtn, els.matrixAddBtn].forEach((button) => {
    button.addEventListener("click", () => openModal(null, button));
  });
  els.closeModalBtn.addEventListener("click", () => closeModal());
  els.cancelModalBtn.addEventListener("click", () => closeModal());
  els.habitModal.addEventListener("click", (event) => {
    if (event.target === els.habitModal) closeModal();
  });
  els.habitForm.querySelectorAll('input[name="frequency"]').forEach((radio) => {
    radio.addEventListener("change", (event) => els.daysPicker.classList.toggle("hidden", event.target.value === "daily"));
  });
  els.habitForm.addEventListener("submit", handleFormSubmit);

  els.dashboardTodayList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action='toggle']");
    if (button) toggleHabitDate(button.dataset.id, todayKey(), button);
  });
  els.matrixWrapper.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action='toggle-date']");
    if (button && !button.disabled) toggleHabitDate(button.dataset.id, button.dataset.date, button);
  });
  els.monthCalendar.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-date]");
    if (button && !button.disabled) openDayDetails(button.dataset.date, button);
  });
  els.todayDetailsBtn.addEventListener("click", () => openDayDetails(todayKey(), els.todayDetailsBtn));
  els.dayDetailCloseBtn.addEventListener("click", () => closeDayDetails());
  els.dayDetailCancelBtn.addEventListener("click", () => closeDayDetails());
  els.dayDetailSaveBtn.addEventListener("click", saveDayDetails);
  els.dayDetailModal.addEventListener("click", (event) => {
    if (event.target === els.dayDetailModal) closeDayDetails();
  });
  els.dayDetailList.addEventListener("input", updateDayDraftFromEvent);
  els.dayDetailList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action='day-toggle']");
    if (!button) return;
    const index = Number(button.dataset.index);
    const entry = dayDraft[index];
    if (!entry || (!entry.scheduled && !entry.completed)) return;
    entry.completed = !entry.completed;
    dayDetailsDirty = true;
    renderDayDetails();
    els.dayDetailList.querySelector(`button[data-action='day-toggle'][data-index='${index}']`)?.focus();
  });
  els.habitsList.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;
    if (action === "toggle") toggleHabitDate(id, todayKey(), button);
    if (action === "edit") {
      const habit = state.habits.find((item) => item.id === id);
      if (habit) openModal(habit, button);
    }
    if (action === "delete") deleteHabit(id);
  });

  els.tabToday.addEventListener("click", () => {
    activeTab = "today";
    renderTodayView();
  });
  els.tabAll.addEventListener("click", () => {
    activeTab = "all";
    renderTodayView();
  });
  [els.tabToday, els.tabAll].forEach((tab) => {
    tab.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === "Home" || event.key === "ArrowLeft" ? els.tabToday : els.tabAll;
      next.click();
      next.focus();
    });
  });
  els.exportBtn.addEventListener("click", exportJson);
  els.importInput.addEventListener("change", importJson);
  els.demoDataBtn.addEventListener("click", loadDemoData);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!els.dayDetailModal.classList.contains("hidden")) {
        event.preventDefault();
        closeDayDetails();
      } else if (!els.habitModal.classList.contains("hidden")) {
        event.preventDefault();
        closeModal();
      }
      return;
    }

    const dialog = getOpenDialog();
    if (dialog) {
      if (event.key === "Tab") {
        const focusable = focusableModalElements(dialog);
        if (focusable.length === 0) {
          event.preventDefault();
          dialog.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.defaultPrevented) return;
    const target = event.target;
    const tag = target && target.tagName ? target.tagName : "";
    if (["INPUT", "TEXTAREA", "SELECT"].includes(tag) || (target && target.isContentEditable)) return;

    const key = event.key.toLowerCase();
    if (key === "n") {
      event.preventDefault();
      openModal();
    } else if (key === "d") {
      setView("dashboard");
    } else if (key === "m") {
      setView("matrix");
    } else if (key === "t") {
      setView("today");
    } else if (key === "c") {
      const index = (THEMES.indexOf(state.preferences.theme) + 1) % THEMES.length;
      const saved = applyTheme(THEMES[index]);
      showToast(saved ? `Тема: ${THEMES[index]}` : "Тема изменена, но браузер не смог сохранить настройки.");
    } else if (/^[1-7]$/.test(key)) {
      const todayHabits = state.habits.filter((habit) => isScheduledForDate(habit, new Date()));
      const habit = todayHabits[Number(key) - 1];
      if (habit) toggleHabitDate(habit.id, todayKey());
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      if (lastRenderedDate !== todayKey()) render();
      checkReminders();
      scheduleDailyRefresh();
    }
  });

  document.documentElement.setAttribute("data-theme", state.preferences.theme);
  document.querySelector('meta[name="theme-color"]').setAttribute("content", THEME_COLORS[state.preferences.theme]);
  els.themeSelect.value = state.preferences.theme;
  updateSoundButton();
  render();
  if (state.preferences.theme !== safeGetItem(LEGACY_THEME_KEY)) {
    try { window.localStorage.setItem(LEGACY_THEME_KEY, state.preferences.theme); } catch { /* Optional legacy compatibility. */ }
  }
  try { window.localStorage.setItem(LEGACY_SOUND_KEY, state.preferences.soundEnabled ? "on" : "off"); } catch { /* Optional legacy compatibility. */ }
  if (shouldPersistInitialState) {
    if (!saveState()) showToast("Браузер не смог включить автосохранение. Проверьте настройки хранилища.");
    else if (loadWarning) showToast(loadWarning);
  } else if (loadWarning) {
    showToast(loadWarning);
  }
  scheduleDailyRefresh();
  setInterval(checkReminders, 20000);
})();
