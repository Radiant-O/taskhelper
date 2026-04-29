// api.js - Simple Supabase REST client (no alert() — throws errors for callers to handle)

class SupabaseApi {
  constructor() {
    this.url = null;
    this.key = null;
    this.syncKey = null;
  }

  init(url, key, syncKey) {
    this.url = url?.trim();
    if (this.url && this.url.endsWith('/')) {
      this.url = this.url.slice(0, -1);
    }
    this.key = key?.trim();
    this.syncKey = syncKey?.trim();
    return this.isConfigured();
  }

  isConfigured() {
    return !!(this.url && this.key && this.syncKey);
  }

  get headers() {
    return {
      'apikey': this.key,
      'Authorization': `Bearer ${this.key}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    };
  }

  async fetchTasks() {
    if (!this.isConfigured()) return [];
    const res = await fetch(
      `${this.url}/rest/v1/tm_tasks?sync_key=eq.${encodeURIComponent(this.syncKey)}&order=created_at.desc`,
      { headers: this.headers }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || data.hint || 'Supabase Fetch Error');
    return data;
  }

  async addTask(task) {
    if (!this.isConfigured()) return null;
    const payload = {
      sync_key: this.syncKey,
      title: task.title,
      datetime: task.datetime || null,
      is_done: task.is_done || false,
      subtasks: task.subtasks || []
    };
    const res = await fetch(`${this.url}/rest/v1/tm_tasks`, {
      method: 'POST',
      headers: this.headers,
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || 'Supabase Insert Error');
    return data;
  }

  async updateTask(id, updates) {
    if (!this.isConfigured()) return null;
    const res = await fetch(`${this.url}/rest/v1/tm_tasks?id=eq.${id}`, {
      method: 'PATCH',
      headers: this.headers,
      body: JSON.stringify(updates)
    });
    if (!res.ok) {
      const data = await res.json();
      throw new Error(data.message || 'Supabase Update Error');
    }
    return await res.json();
  }

  async deleteTask(id) {
    if (!this.isConfigured()) return;
    const res = await fetch(`${this.url}/rest/v1/tm_tasks?id=eq.${id}`, {
      method: 'DELETE',
      headers: this.headers
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || 'Supabase Delete Error');
    }
  }
}

// Global API instance
const api = new SupabaseApi();
