(function () {
  "use strict";

  const LEGACY_STORAGE_KEY = "today-todo-v1";
  const DB_NAME = "today-todo-idb";
  const DB_VERSION = 1;
  const STORE = "kv";
  const IDB_KEY = "tasks";

  /** @typedef {{ id: string, name: string, type: string, dataUrl: string }} TaskAttachment */
  /** @typedef {{ id: string, title: string, time: string | null, priority: 'low' | 'medium' | 'high', done: boolean, dateKey: string, attachments?: TaskAttachment[] }} Task */

  const els = {
    todayLabel: document.getElementById("todayLabel"),
    form: document.getElementById("taskForm"),
    title: document.getElementById("taskTitle"),
    time: document.getElementById("taskTime"),
    priority: document.getElementById("taskPriority"),
    files: document.getElementById("taskFiles"),
    list: document.getElementById("taskList"),
    empty: document.getElementById("emptyState"),
    chips: document.querySelectorAll(".chip"),
    clearDone: document.getElementById("clearDone"),
  };

  let filter = "all";

  /** @type {Promise<IDBDatabase> | null} */
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE);
          }
        };
      });
    }
    return dbPromise;
  }

  /** @returns {Promise<Task[]>} */
  async function loadAll() {
    const db = await openDb();
    const tasks = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const req = tx.objectStore(STORE).get(IDB_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (tasks !== undefined && tasks !== null) {
      return Array.isArray(tasks) ? tasks : [];
    }
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          await saveAll(parsed);
          localStorage.removeItem(LEGACY_STORAGE_KEY);
          return parsed;
        }
      }
    } catch {
      /* ignore */
    }
    return [];
  }

  /** @param {Task[]} taskList */
  async function saveAll(taskList) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.oncomplete = () => resolve(undefined);
      tx.onerror = () => reject(tx.error);
      tx.objectStore(STORE).put(taskList, IDB_KEY);
    });
  }

  function todayKey() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatTodayLabel() {
    const d = new Date();
    const w = ["일", "월", "화", "수", "목", "금", "토"];
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${w[d.getDay()]})`;
  }

  /** @param {Task[]} all */
  function filterTodayTasks(all) {
    const key = todayKey();
    return all.filter((t) => t.dateKey === key);
  }

  const priorityLabels = { low: "낮음", medium: "보통", high: "높음" };

  /** @param {File} file */
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(/** @type {string} */ (r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  }

  /** @param {Task} task */
  function renderItem(task) {
    const li = document.createElement("li");
    li.className = "task-item" + (task.done ? " task-item--done" : "");
    li.dataset.id = task.id;

    const check = document.createElement("button");
    check.type = "button";
    check.className = "task-item__check";
    check.setAttribute("role", "checkbox");
    check.setAttribute("aria-checked", task.done ? "true" : "false");
    check.setAttribute("aria-label", task.done ? "완료 취소" : "완료로 표시");
    check.addEventListener("click", () => toggleDone(task.id));

    const body = document.createElement("div");
    body.className = "task-item__body";

    const title = document.createElement("p");
    title.className = "task-item__title";
    title.textContent = task.title;

    const meta = document.createElement("div");
    meta.className = "task-item__meta";

    if (task.time) {
      const timeEl = document.createElement("span");
      timeEl.className = "task-item__time";
      timeEl.textContent = task.time;
      meta.appendChild(timeEl);
    }

    const pr = document.createElement("span");
    pr.className = "task-item__priority task-item__priority--" + task.priority;
    pr.textContent = priorityLabels[task.priority];
    meta.appendChild(pr);

    body.appendChild(title);
    if (meta.childNodes.length) body.appendChild(meta);

    const attachments = task.attachments && task.attachments.length ? task.attachments : [];
    if (attachments.length) {
      const wrap = document.createElement("div");
      wrap.className = "task-item__attachments";
      attachments.forEach((att) => {
        const row = document.createElement("div");
        row.className = "task-item__attach-row";

        const a = document.createElement("a");
        a.href = att.dataUrl;
        a.download = att.name;
        a.className = "task-item__attach-link";
        a.textContent = att.name;
        a.setAttribute("aria-label", `${att.name} 다운로드`);

        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "task-item__attach-remove";
        rm.setAttribute("aria-label", "첨부 삭제");
        rm.textContent = "✕";
        rm.addEventListener("click", () => removeAttachment(task.id, att.id));

        row.appendChild(a);
        row.appendChild(rm);
        wrap.appendChild(row);
      });
      body.appendChild(wrap);
    }

    const del = document.createElement("button");
    del.type = "button";
    del.className = "task-item__delete";
    del.setAttribute("aria-label", "삭제");
    del.textContent = "✕";
    del.addEventListener("click", () => removeTask(task.id));

    li.appendChild(check);
    li.appendChild(body);
    li.appendChild(del);
    return li;
  }

  async function render() {
    const all = await loadAll();
    let tasks = filterTodayTasks(all);
    if (filter === "active") tasks = tasks.filter((t) => !t.done);
    else if (filter === "done") tasks = tasks.filter((t) => t.done);

    tasks.sort((a, b) => {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1;
      if (a.time && b.time) return a.time.localeCompare(b.time);
      if (a.time) return -1;
      if (b.time) return 1;
      const order = { high: 0, medium: 1, low: 2 };
      if (order[a.priority] !== order[b.priority]) return order[a.priority] - order[b.priority];
      return a.title.localeCompare(b.title, "ko");
    });

    els.list.innerHTML = "";
    tasks.forEach((t) => els.list.appendChild(renderItem(t)));
    els.empty.hidden = tasks.length > 0;
  }

  async function toggleDone(id) {
    const all = await loadAll();
    const t = all.find((x) => x.id === id);
    if (t) {
      t.done = !t.done;
      await saveAll(all);
      await render();
    }
  }

  async function removeTask(id) {
    const all = await loadAll();
    await saveAll(all.filter((x) => x.id !== id));
    await render();
  }

  async function removeAttachment(taskId, attachmentId) {
    const all = await loadAll();
    const t = all.find((x) => x.id === taskId);
    if (!t || !t.attachments) return;
    t.attachments = t.attachments.filter((a) => a.id !== attachmentId);
    if (t.attachments.length === 0) delete t.attachments;
    await saveAll(all);
    await render();
  }

  els.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = els.title.value.trim();
    if (!title) return;

    const fileList = els.files && els.files.files ? Array.from(els.files.files) : [];

    /** @type {TaskAttachment[]} */
    let attachments = [];
    try {
      for (const f of fileList) {
        const dataUrl = await readFileAsDataUrl(f);
        attachments.push({
          id: crypto.randomUUID(),
          name: f.name,
          type: f.type || "application/octet-stream",
          dataUrl,
        });
      }
    } catch {
      alert("첨부 파일을 읽는 중 오류가 났습니다. 다시 시도해 주세요.");
      return;
    }

    const timeVal = els.time.value.trim();
    /** @type {Task} */
    const task = {
      id: crypto.randomUUID(),
      title,
      time: timeVal || null,
      priority: /** @type {'low'|'medium'|'high'} */ (els.priority.value),
      done: false,
      dateKey: todayKey(),
    };
    if (attachments.length) task.attachments = attachments;

    try {
      const all = await loadAll();
      await saveAll([...all, task]);
    } catch (err) {
      if (err instanceof DOMException && err.name === "QuotaExceededError") {
        alert(
          "브라우저 저장 공간이 부족해 저장하지 못했습니다. 첨부를 줄이거나 다른 할 일을 지운 뒤 다시 시도해 주세요."
        );
        return;
      }
      throw err;
    }
    els.title.value = "";
    els.time.value = "";
    els.priority.value = "medium";
    if (els.files) els.files.value = "";
    els.title.focus();
    await render();
  });

  els.chips.forEach((chip) => {
    chip.addEventListener("click", async () => {
      const f = chip.getAttribute("data-filter");
      if (!f) return;
      filter = f;
      els.chips.forEach((c) => c.classList.toggle("chip--active", c === chip));
      await render();
    });
  });

  els.clearDone.addEventListener("click", async () => {
    const key = todayKey();
    const all = await loadAll();
    const next = all.filter((t) => !(t.dateKey === key && t.done));
    await saveAll(next);
    await render();
  });

  els.todayLabel.textContent = formatTodayLabel();
  void render();

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      els.todayLabel.textContent = formatTodayLabel();
      void render();
    }
  });
})();
