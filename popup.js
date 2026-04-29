// popup.js - Main logic (local-first, offline-capable)

document.addEventListener('DOMContentLoaded', async () => {

  // ── Icons ────────────────────────────────────────────────────────────────
  document.getElementById('tab-active').innerHTML   = Icons.list    + ' Active';
  document.getElementById('tab-history').innerHTML  = Icons.history + ' History';
  document.getElementById('tab-settings').innerHTML = Icons.settings + ' Settings';
  document.getElementById('btn-save-task').innerHTML = Icons.save   + ' Save Task';

  // ── State ────────────────────────────────────────────────────────────────
  let tasks = [];
  let subtasksDraft = [];

  // ── Elements ─────────────────────────────────────────────────────────────
  const tabs              = document.querySelectorAll('.tab');
  const views             = document.querySelectorAll('.view');
  const elTaskInput       = document.getElementById('new-task-input');
  const elTaskOptions     = document.getElementById('task-options');
  const elTimeInput       = document.getElementById('new-task-time');
  const elSubtasksContainer = document.getElementById('subtasks-container');
  const btnAddSubtask     = document.getElementById('btn-add-subtask');
  const btnSaveTask       = document.getElementById('btn-save-task');
  const activeTaskList    = document.getElementById('active-tasks-list');
  const historyTaskList   = document.getElementById('history-tasks-list');

  // Settings
  const elSyncKey         = document.getElementById('sync-key');
  const elSbUrl           = document.getElementById('sb-url');
  const elSbKey           = document.getElementById('sb-key');
  const elSyncInterval    = document.getElementById('sync-interval');
  const btnSaveSettings   = document.getElementById('btn-save-settings');
  const btnSyncNow        = document.getElementById('btn-sync-now');
  const msgSettings       = document.getElementById('settings-msg');

  // Sync status bar
  const syncBar           = document.getElementById('sync-bar');
  const syncBarText       = document.getElementById('sync-bar-text');
  const syncBarDot        = document.getElementById('sync-bar-dot');

  // ── Load Settings ─────────────────────────────────────────────────────────
  const settings = await chrome.storage.local.get(['syncKey', 'sbUrl', 'sbKey', 'syncInterval']);

  let currentSyncKey = settings.syncKey;
  if (!currentSyncKey) {
    currentSyncKey = 'sync-' + Math.random().toString(36).substring(2, 10);
    await chrome.storage.local.set({ syncKey: currentSyncKey });
  }

  elSyncKey.value       = currentSyncKey;
  elSbUrl.value         = settings.sbUrl || '';
  elSbKey.value         = settings.sbKey || '';
  elSyncInterval.value  = settings.syncInterval || '5';

  // Init API (credentials may already be stored)
  api.init(elSbUrl.value, elSbKey.value, elSyncKey.value);

  // ── Tabs ──────────────────────────────────────────────────────────────────
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t  => t.classList.remove('active'));
      views.forEach(v => v.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`view-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // ── Task Input ────────────────────────────────────────────────────────────
  elTaskInput.addEventListener('focus', () => {
    elTaskOptions.classList.remove('collapse');
  });

  btnAddSubtask.addEventListener('click', () => {
    subtasksDraft.push({ id: Date.now().toString(), title: '', is_done: false });
    renderSubtasksDraft();
  });

  function renderSubtasksDraft() {
    elSubtasksContainer.innerHTML = '';
    subtasksDraft.forEach(st => {
      const div = document.createElement('div');
      div.className = 'subtask-item';
      div.innerHTML = `
        <input type="text" placeholder="Subtask details..." value="${st.title}" data-id="${st.id}" class="subtask-input">
        <button class="btn-icon delete-subtask" data-id="${st.id}">${Icons.trash}</button>
      `;
      elSubtasksContainer.appendChild(div);
      div.querySelector('.subtask-input').addEventListener('input', e => { st.title = e.target.value; });
      div.querySelector('.delete-subtask').addEventListener('click', () => {
        subtasksDraft = subtasksDraft.filter(s => s.id !== st.id);
        renderSubtasksDraft();
      });
    });
  }

  // ── Save Task (local-first) ───────────────────────────────────────────────
  btnSaveTask.addEventListener('click', async () => {
    const title = elTaskInput.value.trim();
    if (!title) return;

    btnSaveTask.disabled = true;
    btnSaveTask.innerHTML = 'Saving...';

    const validSubtasks = subtasksDraft.filter(s => s.title.trim() !== '');
    const localId = `local_${Date.now()}`;

    const newTask = {
      id: localId,
      sync_key: currentSyncKey,
      title,
      datetime: elTimeInput.value || null,
      is_done: false,
      subtasks: validSubtasks,
      created_at: new Date().toISOString(),
      _pending: true
    };

    // 1. Write locally — instant
    const cached = await localDB.getTasks();
    cached.unshift(newTask);
    await localDB.setTasks(cached);
    tasks = cached;

    // 2. Enqueue sync op (if Supabase is configured)
    if (api.isConfigured()) {
      await localDB.enqueue({
        type: 'add',
        localId,
        payload: { title, datetime: newTask.datetime, is_done: false, subtasks: validSubtasks }
      });
    }

    // 3. Schedule alarm locally using temp ID (will be re-registered after sync with real ID)
    if (newTask.datetime) {
      const t = new Date(newTask.datetime).getTime();
      if (t > Date.now()) {
        chrome.alarms.create(`task_${localId}`, { when: t });
        const cache = await chrome.storage.local.get(['upcomingTasks']);
        const u = cache.upcomingTasks || {};
        u[localId] = newTask;
        await chrome.storage.local.set({ upcomingTasks: u });
      }
    }

    // Reset form
    elTaskInput.value = '';
    elTimeInput.value = '';
    subtasksDraft = [];
    renderSubtasksDraft();
    elTaskOptions.classList.add('collapse');

    renderTasks();
    updateSyncStatus();

    btnSaveTask.disabled = false;
    btnSaveTask.innerHTML = Icons.save + ' Save Task';
  });

  // ── Local-first Update helper ─────────────────────────────────────────────
  async function localUpdate(taskId, updates) {
    const cached = await localDB.getTasks();
    const idx = cached.findIndex(t => t.id === taskId);
    if (idx > -1) {
      cached[idx] = { ...cached[idx], ...updates };
      await localDB.setTasks(cached);
      tasks = cached;
    }

    if (api.isConfigured()) {
      if (String(taskId).startsWith('local_')) {
        // Not yet synced — patch the queued 'add' op directly
        const queue = await localDB.getQueue();
        const addIdx = queue.findIndex(q => q.type === 'add' && q.localId === taskId);
        if (addIdx > -1) {
          queue[addIdx].payload = { ...queue[addIdx].payload, ...updates };
          await chrome.storage.local.set({ pendingQueue: queue });
        }
      } else {
        await localDB.enqueue({ type: 'update', id: taskId, payload: updates });
      }
    }
  }

  // ── Local-first Delete helper ─────────────────────────────────────────────
  async function localDelete(taskId) {
    const cached = await localDB.getTasks();
    await localDB.setTasks(cached.filter(t => t.id !== taskId));
    tasks = tasks.filter(t => t.id !== taskId);

    if (api.isConfigured()) {
      if (String(taskId).startsWith('local_')) {
        // Was never synced — just drop the 'add' op from the queue
        await localDB.removeFromQueue(q => q.type === 'add' && q.localId === taskId);
      } else {
        await localDB.enqueue({ type: 'delete', id: taskId });
      }
    }
  }

  // ── Settings Save ─────────────────────────────────────────────────────────
  btnSaveSettings.addEventListener('click', async () => {
    btnSaveSettings.disabled = true;
    const url      = elSbUrl.value.trim();
    const key      = elSbKey.value.trim();
    const sync     = elSyncKey.value.trim();
    const interval = elSyncInterval.value;

    await chrome.storage.local.set({ sbUrl: url, sbKey: key, syncKey: sync, syncInterval: interval });
    api.init(url, key, sync);

    // Tell background worker to re-register the alarm with new interval
    chrome.runtime.sendMessage({ type: 'UPDATE_SYNC_INTERVAL' }).catch(() => {});

    msgSettings.textContent = 'Settings saved! Reloading...';
    setTimeout(() => location.reload(), 900);
  });

  // ── Sync Now button ───────────────────────────────────────────────────────
  btnSyncNow.addEventListener('click', async () => {
    if (!api.isConfigured()) {
      msgSettings.textContent = 'Configure Supabase first.';
      return;
    }
    btnSyncNow.disabled = true;
    btnSyncNow.textContent = 'Syncing...';
    setSyncBarState('syncing');
    chrome.runtime.sendMessage({ type: 'SYNC_NOW' }, () => {
      btnSyncNow.disabled = false;
      btnSyncNow.textContent = 'Sync Now';
    });
  });

  // ── Listen for background sync events ─────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'SYNC_COMPLETE') {
      // Reload tasks from local storage (background already updated it)
      localDB.getTasks().then(t => {
        tasks = t;
        renderTasks();
        updateSyncStatus();
      });
    }
    if (msg.type === 'SYNC_STATUS_UPDATE') {
      updateSyncStatus();
    }
  });

  // ── Sync Status Bar ───────────────────────────────────────────────────────
  function setSyncBarState(status, lastSynced) {
    syncBar.className = 'sync-bar'; // reset
    const isOnline = navigator.onLine;

    const states = {
      synced:         { dot: 'dot-green',  text: `Synced ${lastSynced ? timeAgo(lastSynced) : ''}` },
      syncing:        { dot: 'dot-blue',   text: 'Syncing...' },
      offline:        { dot: 'dot-yellow', text: 'Offline — changes saved locally' },
      error:          { dot: 'dot-red',    text: 'Sync error — will retry' },
      not_configured: { dot: 'dot-grey',   text: 'Local only (no Supabase configured)' },
      pending:        { dot: 'dot-yellow', text: 'Offline — changes pending sync' },
      idle:           { dot: 'dot-grey',   text: isOnline ? 'Online' : 'Offline' },
    };

    const s = states[status] || states.idle;
    syncBarDot.className  = `sync-dot ${s.dot}`;
    syncBarText.textContent = s.text;
  }

  async function updateSyncStatus() {
    const meta  = await localDB.getSyncMeta();
    const queue = await localDB.getQueue();
    let status  = meta.syncStatus || 'idle';

    // Override: if there are pending ops and we're offline, show 'pending'
    if (queue.length > 0 && !navigator.onLine) status = 'pending';

    setSyncBarState(status, meta.lastSynced);
  }

  function timeAgo(ts) {
    const diff = Date.now() - ts;
    const mins = Math.floor(diff / 60000);
    if (mins < 1)  return 'just now';
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24)  return `${hrs}h ago`;
    return `${Math.floor(hrs / 24)}d ago`;
  }

  // ── History limit ─────────────────────────────────────────────────────────
  async function checkHistoryLimit() {
    const history = tasks.filter(t => t.is_done);
    if (history.length > 50) {
      const toDelete = history.slice(50);
      for (const t of toDelete) {
        await localDelete(t.id);
      }
    }
  }

  // ── Load Data (local-first) ────────────────────────────────────────────────
  async function loadData() {
    activeTaskList.innerHTML = '<div class="loading">Loading...</div>';

    // 1. Load from local cache — instant
    tasks = await localDB.getTasks();
    renderTasks();
    updateSyncStatus();

    // 2. Trigger background sync if online & configured (non-blocking)
    if (api.isConfigured() && navigator.onLine) {
      chrome.runtime.sendMessage({ type: 'SYNC_NOW' }).catch(() => {});
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────
  function renderTasks() {
    activeTaskList.innerHTML  = '';
    historyTaskList.innerHTML = '';

    const active  = tasks.filter(t => !t.is_done);
    const history = tasks.filter(t => t.is_done);

    if (active.length === 0) {
      activeTaskList.innerHTML = '<div class="loading">All caught up!</div>';
    } else {
      active.forEach(t => renderTaskItem(t, activeTaskList));
    }

    if (history.length === 0) {
      historyTaskList.innerHTML = '<div class="loading">No history yet.</div>';
    } else {
      history.forEach(t => renderTaskItem(t, historyTaskList));
    }

    checkHistoryLimit();
  }

  function renderTaskItem(task, container) {
    const div = document.createElement('div');
    div.className = `task-item ${task.is_done ? 'done' : ''}`;

    function renderView() {
      let timeHtml = '';
      if (task.datetime) {
        const dt = new Date(task.datetime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });
        timeHtml = `<div class="task-meta">${Icons.clock} ${dt}</div>`;
      }

      let pendingBadge = task._pending
        ? `<span class="pending-badge" title="Not yet synced">⏳</span>`
        : '';

      let subHtml = '';
      if (task.subtasks && task.subtasks.length > 0) {
        subHtml = `<div class="subtasks-list">
          ${task.subtasks.map((st, i) => `
            <div class="subtask-item">
              <input type="checkbox" class="subtask-checkbox" data-idx="${i}" ${st.is_done ? 'checked' : ''}>
              <span class="subtask-title" style="${st.is_done ? 'text-decoration:line-through' : ''}">${st.title}</span>
            </div>
          `).join('')}
        </div>`;
      }

      div.innerHTML = `
        <div class="task-header">
          <input type="checkbox" class="task-checkbox" ${task.is_done ? 'checked' : ''}>
          <span class="task-title">${task.title}</span>
          ${pendingBadge}
          <button class="btn-icon edit-task"   title="Edit">${Icons.edit}</button>
          <button class="btn-icon delete-task" title="Delete">${Icons.trash}</button>
        </div>
        ${timeHtml}
        ${subHtml}
      `;

      // Toggle done
      div.querySelector('.task-checkbox').addEventListener('change', async (e) => {
        const done = e.target.checked;
        await localUpdate(task.id, { is_done: done });
        task.is_done = done;
        div.classList.toggle('done', done);
        renderTasks();
      });

      // Delete
      div.querySelector('.delete-task').addEventListener('click', async () => {
        div.style.opacity = '0.5';
        await localDelete(task.id);
        renderTasks();
      });

      // Edit
      div.querySelector('.edit-task').addEventListener('click', () => renderEdit());

      // Subtask toggle
      div.querySelectorAll('.subtask-checkbox').forEach(cb => {
        cb.addEventListener('change', async (e) => {
          const sIdx = parseInt(e.target.dataset.idx);
          const sDone = e.target.checked;
          task.subtasks[sIdx].is_done = sDone;
          await localUpdate(task.id, { subtasks: task.subtasks });
          renderTasks();
        });
      });
    }

    function renderEdit() {
      div.innerHTML = `
        <div class="edit-mode-container">
          <input type="text" class="edit-title-input" value="${task.title.replace(/"/g, '&quot;')}">
          <input type="datetime-local" class="edit-time-input" value="${task.datetime ? task.datetime.substring(0, 16) : ''}">
          <div style="font-size:11px;margin-top:4px;">Subtasks:</div>
          <div class="edit-subtasks-list">
            ${task.subtasks.map((st, i) => `
              <div style="display:flex;gap:4px;align-items:center;">
                <input type="text" class="edit-subtask-title" data-idx="${i}" value="${st.title.replace(/"/g, '&quot;')}" style="flex:1;">
                <button class="btn-icon delete-subtask-btn" type="button">${Icons.trash}</button>
              </div>
            `).join('')}
          </div>
          <div style="display:flex;gap:4px;align-items:center;">
            <input type="text" class="new-subtask-input" placeholder="Add a new subtask..." style="flex:1;">
          </div>
          <div style="display:flex;gap:8px;margin-top:8px;">
            <button class="btn btn-primary btn-sm save-edit-btn" style="flex:1;">Save</button>
            <button class="btn btn-secondary btn-sm cancel-edit-btn" style="flex:1;">Cancel</button>
          </div>
        </div>
      `;

      div.querySelector('.cancel-edit-btn').addEventListener('click', () => renderView());

      div.querySelector('.save-edit-btn').addEventListener('click', async () => {
        const btn = div.querySelector('.save-edit-btn');
        btn.textContent = 'Saving...';
        btn.disabled = true;

        const newTitle = div.querySelector('.edit-title-input').value.trim();
        const newTime  = div.querySelector('.edit-time-input').value || null;

        const existingSubInputs = div.querySelectorAll('.edit-subtask-title');
        let newSubtasks = [];
        existingSubInputs.forEach(inp => {
          const idx = parseInt(inp.dataset.idx);
          const txt = inp.value.trim();
          if (txt) newSubtasks.push({ ...task.subtasks[idx], title: txt });
        });

        const newSub = div.querySelector('.new-subtask-input').value.trim();
        if (newSub) newSubtasks.push({ id: Date.now().toString(), title: newSub, is_done: false });

        const updates = { title: newTitle, datetime: newTime, subtasks: newSubtasks };
        task.title    = newTitle;
        task.datetime = newTime;
        task.subtasks = newSubtasks;

        await localUpdate(task.id, updates);

        // Re-register alarm if datetime changed
        if (newTime) {
          const t = new Date(newTime).getTime();
          if (t > Date.now()) chrome.alarms.create(`task_${task.id}`, { when: t });
        } else {
          chrome.alarms.clear(`task_${task.id}`);
        }

        renderView();
      });

      div.querySelectorAll('.delete-subtask-btn').forEach(btn => {
        btn.addEventListener('click', e => e.target.closest('div').remove());
      });
    }

    container.appendChild(div);
    renderView();
  }

  // ── Initial Load ──────────────────────────────────────────────────────────
  loadData();

  // Update sync bar every 30s so "Synced X ago" stays fresh
  setInterval(updateSyncStatus, 30000);

  // React to online/offline changes
  window.addEventListener('online',  () => {
    updateSyncStatus();
    if (api.isConfigured()) chrome.runtime.sendMessage({ type: 'SYNC_NOW' }).catch(() => {});
  });
  window.addEventListener('offline', () => updateSyncStatus());
});
