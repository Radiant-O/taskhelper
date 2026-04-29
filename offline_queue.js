// offline_queue.js - Local-first data layer

const localDB = {

  // ── Tasks ──────────────────────────────────────────────
  async getTasks() {
    return new Promise(resolve =>
      chrome.storage.local.get(['tasks'], res => resolve(res.tasks || []))
    );
  },

  async setTasks(tasks) {
    return new Promise(resolve =>
      chrome.storage.local.set({ tasks }, resolve)
    );
  },

  // ── Pending Queue ──────────────────────────────────────
  async getQueue() {
    return new Promise(resolve =>
      chrome.storage.local.get(['pendingQueue'], res => resolve(res.pendingQueue || []))
    );
  },

  async enqueue(op) {
    const queue = await this.getQueue();

    // Merge consecutive updates on the same remote ID to avoid redundant calls
    if (op.type === 'update') {
      const i = queue.findIndex(q => q.type === 'update' && q.id === op.id);
      if (i > -1) {
        queue[i].payload = { ...queue[i].payload, ...op.payload };
        queue[i].timestamp = Date.now();
        return new Promise(resolve => chrome.storage.local.set({ pendingQueue: queue }, resolve));
      }
    }

    queue.push({ ...op, timestamp: Date.now() });
    return new Promise(resolve => chrome.storage.local.set({ pendingQueue: queue }, resolve));
  },

  async removeFromQueue(predicate) {
    const queue = await this.getQueue();
    const filtered = queue.filter(op => !predicate(op));
    return new Promise(resolve => chrome.storage.local.set({ pendingQueue: filtered }, resolve));
  },

  async clearQueue() {
    return new Promise(resolve => chrome.storage.local.set({ pendingQueue: [] }, resolve));
  },

  // ── Sync Metadata ──────────────────────────────────────
  async getSyncMeta() {
    return new Promise(resolve =>
      chrome.storage.local.get(['syncMeta'], res => resolve(res.syncMeta || { syncStatus: 'idle' }))
    );
  },

  async setSyncMeta(patch) {
    const current = await this.getSyncMeta();
    const merged = { ...current, ...patch };
    return new Promise(resolve => chrome.storage.local.set({ syncMeta: merged }, resolve));
  }
};
