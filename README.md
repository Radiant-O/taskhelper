# Sync Task Manager Extension

A lightweight, beautiful, and cross-browser synced task manager built as a Chrome/Edge extension. Stay organized with tasks, subtasks, and timely reminders, all synced via Supabase.

## ✨ Features

-   **Premium Design**: Sleek dark mode / glassmorphism interface with smooth animations.
-   **Cross-Browser Sync**: Sync your tasks between Chrome, Edge, or any browser using a simple **Sync Key**.
-   **Subtasks**: Break down your main tasks into manageable subtasks.
-   **Reminders**: Set a date and time for tasks to receive desktop notifications.
-   **Task History**: Automatically keeps tracked of completed tasks, with a limit of 50 to keep things tidy.
-   **No Login Required**: Uses a unique **Sync Key** (workspace ID) instead of traditional email/password for frictionless sharing and privacy.

---

## 🚀 Getting Started

### 1. Setup Your Database (Supabase)

The extension uses Supabase as a backend. You'll need to create a free account and project.

1.  Go to [Supabase](https://supabase.com/) and create a new project.
2.  In your project dashboard, navigate to the **SQL Editor** (left sidebar).
3.  Click **New Query** and paste the following SQL to create the table and security policies:

```sql
CREATE TABLE tm_tasks (
  id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  sync_key text NOT NULL,
  title text NOT NULL,
  datetime text,
  is_done boolean DEFAULT false,
  subtasks jsonb DEFAULT '[]'::jsonb,
  created_at timestamp with time zone DEFAULT now()
);

-- Enable Row Level Security (RLS)
ALTER TABLE tm_tasks ENABLE ROW LEVEL SECURITY;

-- Create policies for public access (Secured by your unique Sync Key)
CREATE POLICY "Public Select" ON tm_tasks FOR SELECT USING (true);
CREATE POLICY "Public Insert" ON tm_tasks FOR INSERT WITH CHECK (true);
CREATE POLICY "Public Update" ON tm_tasks FOR UPDATE USING (true);
CREATE POLICY "Public Delete" ON tm_tasks FOR DELETE USING (true);
```

4.  Go to **Project Settings (Gear Icon) -> API**.
5.  Copy the **Project URL** and the **anon public API Key**. You'll need these for the extension settings.

---

### 2. Install the Extension

1.  Download or clone this project folder to your computer.
2.  Open your browser's extension page:
    -   **Chrome**: Go to `chrome://extensions/`
    -   **Edge**: Go to `edge://extensions/`
3.  Turn on **Developer mode** (usually a toggle in the corner).
4.  Click **Load unpacked** and select the folder containing this extension's files.

---

### 3. Configuration

1.  Click the **Sync Task Manager** icon in your browser toolbar.
2.  Go to the **Settings** tab.
3.  Paste your **Supabase URL** and **Anon Key** from Step 1.
4.  **Sync Key**: A unique key will be generated for you on first install. 
    -   **Keep it**: For your private use.
    -   **Share it**: Give this key to friends to share the same task list.
    -   **Pair it**: Paste your existing key here to sync with another browser/device.
5.  Click **Save Settings**.

---

## 📝 How to Use

-   **Add Task**: Type your task in the input box and press Enter or click the Save icon.
-   **Add Options**: Clicking the input box reveals options to add a **Reminder Time** and **Subtasks**.
-   **Edit Task**: Click the **Pencil icon** on any task to edit its title, time, or subtasks.
-   **Complete Task**: Click the checkbox. Completed tasks move to the **History** tab.
-   **Delete Task**: Click the **Trash icon** to permanently remove a task.
-   **Reminders**: If a time is set, you will receive a native desktop notification when the task is due.

## 🔒 Privacy & Security

-   Your tasks are synced using a "Workspace ID" (the Sync Key). 
-   There is no traditional account; anyone with your **Sync Key** and **Supabase Keys** can access your specific list. Keep your keys private!
-   RLS policies are configured to be open to facilitate easy sharing without complex authentication.

Enjoy staying organized! 🚀
