// popup.js - Main logic

document.addEventListener('DOMContentLoaded', async () => {
  // Inject Icons
  document.getElementById('tab-active').innerHTML = Icons.list + ' Active';
  document.getElementById('tab-history').innerHTML = Icons.history + ' History';
  document.getElementById('tab-settings').innerHTML = Icons.settings + ' Settings';
  document.getElementById('btn-save-task').innerHTML = Icons.save + ' Save Task';

  // State
  let tasks = [];
  let subtasksDraft = [];

  // Elements
  const tabs = document.querySelectorAll('.tab');
  const views = document.querySelectorAll('.view');
  
  const elTaskInput = document.getElementById('new-task-input');
  const elTaskOptions = document.getElementById('task-options');
  const elTimeInput = document.getElementById('new-task-time');
  const elSubtasksContainer = document.getElementById('subtasks-container');
  const btnAddSubtask = document.getElementById('btn-add-subtask');
  const btnSaveTask = document.getElementById('btn-save-task');

  const activeTaskList = document.getElementById('active-tasks-list');
  const historyTaskList = document.getElementById('history-tasks-list');

  // Settings
  const elSyncKey = document.getElementById('sync-key');
  const elSbUrl = document.getElementById('sb-url');
  const elSbKey = document.getElementById('sb-key');
  const btnSaveSettings = document.getElementById('btn-save-settings');
  const msgSettings = document.getElementById('settings-msg');

  // Load Settings
  const settings = await chrome.storage.local.get(['syncKey', 'sbUrl', 'sbKey']);
  
  // If there's no sync key at all, generate one and save it instantly so it is permanently yours.
  let currentSyncKey = settings.syncKey;
  if (!currentSyncKey) {
    currentSyncKey = 'sync-' + Math.random().toString(36).substring(2, 10);
    await chrome.storage.local.set({ syncKey: currentSyncKey });
  }

  elSyncKey.value = currentSyncKey;
  elSbUrl.value = settings.sbUrl || '';
  elSbKey.value = settings.sbKey || '';

  // Init API
  const isSetup = api.init(elSbUrl.value, elSbKey.value, elSyncKey.value);

  // Tab switching
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      views.forEach(v => v.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`view-${tab.dataset.tab}`).classList.add('active');
    });
  });

  // Reveal options on input focus
  elTaskInput.addEventListener('focus', () => {
    elTaskOptions.classList.remove('collapse');
  });

  // Adding subtasks manually
  btnAddSubtask.addEventListener('click', () => {
    const id = Date.now().toString();
    subtasksDraft.push({ id, title: '', is_done: false });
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
      
      div.querySelector('.subtask-input').addEventListener('input', (e) => {
        st.title = e.target.value;
      });
      div.querySelector('.delete-subtask').addEventListener('click', () => {
        subtasksDraft = subtasksDraft.filter(s => s.id !== st.id);
        renderSubtasksDraft();
      });
    });
  }

  // Save Task
  btnSaveTask.addEventListener('click', async () => {
    if (!isSetup) {
      alert("Please configure Supabase in settings first!");
      tabs[2].click();
      return;
    }

    const title = elTaskInput.value.trim();
    if (!title) return;

    btnSaveTask.disabled = true;
    btnSaveTask.innerHTML = 'Saving...';

    // Subtasks to valid ones
    const validSubtasks = subtasksDraft.filter(s => s.title.trim() !== '');
    
    // Construct task
    const newTask = {
      title,
      datetime: elTimeInput.value || null,
      is_done: false,
      subtasks: validSubtasks
    };

    const res = await api.addTask(newTask);
    // Supabase returns the created row(s) - reset form and reload regardless
    // (addTask throws on error, so if we reach here it succeeded)
    // Reset Form
    elTaskInput.value = '';
    elTimeInput.value = '';
    subtasksDraft = [];
    renderSubtasksDraft();
    elTaskOptions.classList.add('collapse');

    // Handle Alarm scheduling from returned data
    if (res) {
      const savedTask = Array.isArray(res) ? res[0] : res;
      if (savedTask && savedTask.datetime) {
        const t = new Date(savedTask.datetime).getTime();
        if (t > Date.now()) {
          chrome.alarms.create(`task_${savedTask.id}`, { when: t });
          const cache = await chrome.storage.local.get(['upcomingTasks']);
          const u = cache.upcomingTasks || {};
          u[savedTask.id] = savedTask;
          await chrome.storage.local.set({ upcomingTasks: u });
        }
      }
    }

    await loadData();
    btnSaveTask.disabled = false;
    btnSaveTask.innerHTML = Icons.save + ' Save Task';
  });

  // Settings Save
  btnSaveSettings.addEventListener('click', async () => {
    btnSaveSettings.disabled = true;
    const url = elSbUrl.value.trim();
    const key = elSbKey.value.trim();
    const sync = elSyncKey.value.trim();
    
    await chrome.storage.local.set({ sbUrl: url, sbKey: key, syncKey: sync });
    api.init(url, key, sync);
    
    msgSettings.textContent = 'Settings saved! Restarting...';
    setTimeout(() => location.reload(), 1000);
  });

  // Load Tasks - always checks live configuration, not stale startup boolean
  async function loadData() {
    if (!api.isConfigured()) {
      activeTaskList.innerHTML = '<div class="loading">Please provide Supabase Settings to sync.</div>';
      return;
    }
    activeTaskList.innerHTML = '<div class="loading">Loading tasks...</div>';
    
    tasks = await api.fetchTasks();
    renderTasks();
  }

  async function checkHistoryLimit() {
    const history = tasks.filter(t => t.is_done);
    if (history.length > 50) {
      // It's ordered desc by setup, so last ones are oldest
      const toDelete = history.slice(50);
      for (const t of toDelete) {
        await api.deleteTask(t.id);
        tasks = tasks.filter(x => x.id !== t.id);
      }
    }
  }

  function renderTasks() {
    activeTaskList.innerHTML = '';
    historyTaskList.innerHTML = '';
    
    const active = tasks.filter(t => !t.is_done);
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
          <button class="btn-icon edit-task" title="Edit">${Icons.edit}</button>
          <button class="btn-icon delete-task" title="Delete">${Icons.trash}</button>
        </div>
        ${timeHtml}
        ${subHtml}
      `;

      // Toggle Task
      div.querySelector('.task-checkbox').addEventListener('change', async (e) => {
        const done = e.target.checked;
        const targetList = done ? historyTaskList : activeTaskList;
        
        div.classList.toggle('done', done);
        targetList.prepend(div);
        
        const idx = tasks.findIndex(x => x.id === task.id);
        if (idx > -1) tasks[idx].is_done = done;
        
        await api.updateTask(task.id, { is_done: done });
        renderTasks();
      });

      // Delete Task
      div.querySelector('.delete-task').addEventListener('click', async () => {
        div.style.opacity = '0.5';
        await api.deleteTask(task.id);
        tasks = tasks.filter(x => x.id !== task.id);
        renderTasks(); 
      });

      // Edit Task
      div.querySelector('.edit-task').addEventListener('click', () => {
        renderEdit();
      });

      // Toggle Subtask
      const subChecks = div.querySelectorAll('.subtask-checkbox');
      subChecks.forEach(cb => {
        cb.addEventListener('change', async (e) => {
          const sIdx = e.target.dataset.idx;
          const sDone = e.target.checked;
          
          task.subtasks[sIdx].is_done = sDone;
          await api.updateTask(task.id, { subtasks: task.subtasks });
          renderTasks();
        });
      });
    }

    function renderEdit() {
      // Build Edit form HTML
      div.innerHTML = `
        <div class="edit-mode-container">
          <input type="text" class="edit-title-input" value="${task.title.replace(/"/g, '&quot;')}">
          <input type="datetime-local" class="edit-time-input" value="${task.datetime ? task.datetime.substring(0, 16) : ''}">
          <div style="font-size: 11px; margin-top:4px;">Subtasks:</div>
          <div class="edit-subtasks-list">
            ${task.subtasks.map((st, i) => `
              <div style="display:flex; gap:4px; align-items:center;">
                <input type="text" class="edit-subtask-title" data-idx="${i}" value="${st.title.replace(/"/g, '&quot;')}" style="flex:1;">
                <button class="btn-icon delete-subtask-btn" type="button">${Icons.trash}</button>
              </div>
            `).join('')}
          </div>
          <div style="display:flex; gap:4px; align-items:center;">
             <input type="text" class="new-subtask-input" placeholder="Add a new subtask..." style="flex:1;">
          </div>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="btn btn-primary btn-sm save-edit-btn" style="flex:1;">Save</button>
            <button class="btn btn-secondary btn-sm cancel-edit-btn" style="flex:1;">Cancel</button>
          </div>
        </div>
      `;

      // Cancel Edits
      div.querySelector('.cancel-edit-btn').addEventListener('click', () => {
        renderView(); 
      });

      // Save Edits
      div.querySelector('.save-edit-btn').addEventListener('click', async () => {
        const btn = div.querySelector('.save-edit-btn');
        btn.textContent = 'Saving...';
        btn.disabled = true;

        const newTitle = div.querySelector('.edit-title-input').value.trim();
        const newTime = div.querySelector('.edit-time-input').value || null;
        
        // Collate subtasks
        const existingSubInputs = div.querySelectorAll('.edit-subtask-title');
        let newSubtasks = [];
        
        existingSubInputs.forEach(inp => {
          const idx = parseInt(inp.dataset.idx);
          const txt = inp.value.trim();
          if (txt) {
            newSubtasks.push({ ...task.subtasks[idx], title: txt });
          }
        });

        // Add new subtask if present
        const newSub = div.querySelector('.new-subtask-input').value.trim();
        if (newSub) {
          newSubtasks.push({ id: Date.now().toString(), title: newSub, is_done: false });
        }

        task.title = newTitle;
        task.datetime = newTime;
        task.subtasks = newSubtasks;

        // Perform update
        await api.updateTask(task.id, { 
          title: newTitle, 
          datetime: newTime, 
          subtasks: newSubtasks 
        });

        // Reset alarm if datetime changed
        if (chrome.alarms) {
          if (newTime) {
            const t = new Date(newTime).getTime();
            if (t > Date.now()) {
              chrome.alarms.create(`task_${task.id}`, { when: t });
            }
          } else {
             chrome.alarms.clear(`task_${task.id}`);
          }
        }

        renderView();
      });

      // Delete Subtask dynamically from UI before saving
      const delBtns = div.querySelectorAll('.delete-subtask-btn');
      delBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.target.closest('div').remove(); // remove the flex row
        });
      });
    }

    container.appendChild(div);
    renderView();
  }

  // Initial Load
  loadData();
});
