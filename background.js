// background.js - Service worker: alarms, notifications, and background sync

importScripts('api.js', 'offline_queue.js');

// ── Helpers ────────────────────────────────────────────────────────────────

async function getSettings() {
  return new Promise(resolve =>
    chrome.storage.local.get(['sbUrl', 'sbKey', 'syncKey', 'syncInterval'], resolve)
  );
}

function notifyPopup(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {}); // popup may not be open
}

// ── Sync Alarm ─────────────────────────────────────────────────────────────

async function registerSyncAlarm() {
  const { syncInterval } = await getSettings();
  const mins = Number(syncInterval) || 5;
  await chrome.alarms.clear('sync_alarm');
  chrome.alarms.create('sync_alarm', { delayInMinutes: mins, periodInMinutes: mins });
}

// ── Core Sync Logic ────────────────────────────────────────────────────────

async function syncWithSupabase() {
  const settings = await getSettings();

  if (!settings.sbUrl || !settings.sbKey || !settings.syncKey) {
    await localDB.setSyncMeta({ syncStatus: 'not_configured' });
    notifyPopup({ type: 'SYNC_STATUS_UPDATE' });
    return;
  }

  if (!navigator.onLine) {
    await localDB.setSyncMeta({ syncStatus: 'offline' });
    notifyPopup({ type: 'SYNC_STATUS_UPDATE' });
    return;
  }

  await localDB.setSyncMeta({ syncStatus: 'syncing' });
  notifyPopup({ type: 'SYNC_STATUS_UPDATE' });

  api.init(settings.sbUrl, settings.sbKey, settings.syncKey);

  try {
    const queue = await localDB.getQueue();

    // localId (temp) → real Supabase UUID (for ops that follow an 'add' in the same flush)
    const idMap = {};

    for (const op of queue) {
      try {
        if (op.type === 'add') {
          const res = await api.addTask(op.payload);
          const saved = Array.isArray(res) ? res[0] : res;
          if (saved?.id) {
            idMap[op.localId] = saved.id;
            // Register reminder alarm with the real ID
            if (saved.datetime) {
              const t = new Date(saved.datetime).getTime();
              if (t > Date.now()) {
                chrome.alarms.create(`task_${saved.id}`, { when: t });
                const cache = await new Promise(r => chrome.storage.local.get(['upcomingTasks'], r));
                const u = cache.upcomingTasks || {};
                u[saved.id] = saved;
                chrome.storage.local.set({ upcomingTasks: u });
              }
            }
          }
        } else if (op.type === 'update') {
          const realId = idMap[op.id] || op.id;
          if (realId && !String(realId).startsWith('local_')) {
            await api.updateTask(realId, op.payload);
          }
        } else if (op.type === 'delete') {
          const realId = idMap[op.id] || op.id;
          if (realId && !String(realId).startsWith('local_')) {
            await api.deleteTask(realId);
          }
        }
      } catch (opErr) {
        console.error(`[Sync] op failed (${op.type}):`, opErr);
      }
    }

    // Flush the queue — all ops processed (even if some errored, don't block forever)
    await localDB.clearQueue();

    // Pull authoritative data from Supabase (last-sync-wins)
    const remoteTasks = await api.fetchTasks();
    await localDB.setTasks(remoteTasks);

    const lastSynced = Date.now();
    await localDB.setSyncMeta({ syncStatus: 'synced', lastSynced, errorMsg: null });
    notifyPopup({ type: 'SYNC_COMPLETE', lastSynced });

  } catch (e) {
    console.error('[Sync] failed:', e);
    await localDB.setSyncMeta({ syncStatus: 'error', errorMsg: e.message });
    notifyPopup({ type: 'SYNC_STATUS_UPDATE' });
  }
}

// ── Lifecycle ──────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener(() => registerSyncAlarm());
chrome.runtime.onStartup.addListener(() => registerSyncAlarm());

// ── Alarms ─────────────────────────────────────────────────────────────────

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'sync_alarm') {
    await syncWithSupabase();
    return;
  }

  if (alarm.name.startsWith('task_')) {
    const taskId = alarm.name.replace('task_', '');
    chrome.storage.local.get(['upcomingTasks'], (res) => {
      const upcoming = res.upcomingTasks || {};
      const task = upcoming[taskId];
      if (task) {
        chrome.notifications.create(`notif_${taskId}`, {
          type: 'basic', iconUrl: 'icon.png',
          title: 'Task Reminder', message: task.title, priority: 2
        });
        delete upcoming[taskId];
        chrome.storage.local.set({ upcomingTasks: upcoming });
      } else {
        chrome.notifications.create(`notif_unknown_${taskId}`, {
          type: 'basic', iconUrl: 'icon.png',
          title: 'Task Reminder', message: 'A scheduled task is due now!', priority: 2
        });
      }
    });
  }
});

// ── Messages from Popup ────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'SYNC_NOW') {
    syncWithSupabase()
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true; // keep channel open
  }
  if (msg.type === 'UPDATE_SYNC_INTERVAL') {
    registerSyncAlarm()
      .then(() => sendResponse({ ok: true }));
    return true;
  }
});

// ── Notifications ──────────────────────────────────────────────────────────

chrome.notifications.onClicked.addListener((notifId) => {
  chrome.notifications.clear(notifId);
});
