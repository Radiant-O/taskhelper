// background.js - Service worker for alarms and notifications

chrome.alarms.onAlarm.addListener((alarm) => {
  // We prefixed our task alarms with 'task_'
  if (alarm.name.startsWith('task_')) {
    const taskId = alarm.name.replace('task_', '');
    
    // We can fetch the task details from local storage where we cache upcoming alarms
    chrome.storage.local.get(['upcomingTasks'], (res) => {
      const upcoming = res.upcomingTasks || {};
      const task = upcoming[taskId];
      
      if (task) {
        chrome.notifications.create(`notif_${taskId}`, {
          type: 'basic',
          iconUrl: 'icon.png',
          title: 'Task Reminder',
          message: task.title,
          priority: 2
        });
        
        // Clean up
        delete upcoming[taskId];
        chrome.storage.local.set({ upcomingTasks: upcoming });
      } else {
        // Fallback if not cached
        chrome.notifications.create(`notif_unknown_${taskId}`, {
          type: 'basic',
          iconUrl: 'icon.png',
          title: 'Task Reminder',
          message: 'A scheduled task is due now!',
          priority: 2
        });
      }
    });
  }
});

// Listen to notification clicks
chrome.notifications.onClicked.addListener((notifId) => {
  // Acknowledge by closing
  chrome.notifications.clear(notifId);
  // Ideally open popup or focus tab, but Chrome restricts opening popup programmatically.
});
