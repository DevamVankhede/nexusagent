/**
 * TaskScheduler — Automate recurring tasks on a schedule
 * Stores schedules in .nexus/schedule.json and runs them at specified intervals
 */

import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { setTimeout as setTimeoutPromise } from 'timers/promises';

export interface ScheduledTask {
  id: string;
  name: string;
  prompt: string;
  schedule: ScheduleConfig;
  enabled: boolean;
  lastRun?: string;
  nextRun?: string;
  createdAt: string;
}

export interface ScheduleConfig {
  type: 'daily' | 'hourly' | 'weekly' | 'interval' | 'cron';
  /** For daily/weekly: hour in 24h format (0-23) */
  hour?: number;
  /** For daily/weekly: minute (0-59) */
  minute?: number;
  /** For weekly: day of week (0=Sunday, 6=Saturday) */
  dayOfWeek?: number;
  /** For interval: milliseconds between runs */
  intervalMs?: number;
  /** Cron expression (advanced) */
  cron?: string;
}

const DEFAULT_SCHEDULE_FILE = '.nexus/schedule.json';

export class TaskScheduler {
  private scheduleFile: string;
  private tasks: Map<string, ScheduledTask> = new Map();
  private timers: Map<string, NodeJS.Timeout> = new Map();
  private onExecute?: (task: ScheduledTask) => Promise<string>;
  private running = false;

  constructor(scheduleFile?: string) {
    this.scheduleFile = scheduleFile ?? join(process.cwd(), DEFAULT_SCHEDULE_FILE);
  }

  /** Load tasks from disk */
  async load(): Promise<void> {
    try {
      if (existsSync(this.scheduleFile)) {
        const raw = await readFile(this.scheduleFile, 'utf-8');
        const data = JSON.parse(raw) as ScheduledTask[];
        this.tasks.clear();
        for (const task of data) {
          this.tasks.set(task.id, task);
        }
      }
    } catch {
      this.tasks.clear();
    }
  }

  /** Save tasks to disk */
  async save(): Promise<void> {
    await mkdir(dirname(this.scheduleFile), { recursive: true });
    const data = Array.from(this.tasks.values());
    await writeFile(this.scheduleFile, JSON.stringify(data, null, 2), 'utf-8');
  }

  /** Set the executor function that runs when a task fires */
  setExecutor(fn: (task: ScheduledTask) => Promise<string>): void {
    this.onExecute = fn;
  }

  /** Add a new scheduled task */
  async add(name: string, prompt: string, schedule: ScheduleConfig): Promise<ScheduledTask> {
    const task: ScheduledTask = {
      id: `sched_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      prompt,
      schedule,
      enabled: true,
      createdAt: new Date().toISOString(),
    };

    task.nextRun = this.calculateNextRun(task.schedule);
    this.tasks.set(task.id, task);
    await this.save();
    return task;
  }

  /** Remove a scheduled task */
  async remove(id: string): Promise<boolean> {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    const deleted = this.tasks.delete(id);
    if (deleted) await this.save();
    return deleted;
  }

  /** Enable or disable a task */
  async toggle(id: string, enabled: boolean): Promise<boolean> {
    const task = this.tasks.get(id);
    if (!task) return false;
    task.enabled = enabled;
    await this.save();
    return true;
  }

  /** List all scheduled tasks */
  list(): ScheduledTask[] {
    return Array.from(this.tasks.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Start the scheduler daemon */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    await this.load();

    for (const task of this.tasks.values()) {
      if (task.enabled) {
        this.scheduleNext(task);
      }
    }
  }

  /** Stop the scheduler daemon */
  stop(): void {
    this.running = false;
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  /** Schedule the next execution of a task */
  private scheduleNext(task: ScheduledTask): void {
    if (!this.running || !task.enabled) return;

    const nextRun = this.calculateNextRun(task.schedule);
    if (!nextRun) return;

    task.nextRun = nextRun;
    const delay = new Date(nextRun).getTime() - Date.now();

    if (delay <= 0) {
      // Run immediately if past due
      this.executeTask(task);
      return;
    }

    const timer = setTimeout(() => {
      this.executeTask(task);
    }, delay);

    // Allow the process to exit even if timer is pending
    if (timer.unref) timer.unref();
    this.timers.set(task.id, timer);
  }

  /** Execute a scheduled task */
  private async executeTask(task: ScheduledTask): Promise<void> {
    if (!this.onExecute) return;

    task.lastRun = new Date().toISOString();

    try {
      await this.onExecute(task);
    } catch (error) {
      console.error(`[Scheduler] Error executing task "${task.name}":`, error);
    }

    // Schedule the next run
    this.scheduleNext(task);
    await this.save();
  }

  /** Calculate the next run time based on schedule config */
  private calculateNextRun(schedule: ScheduleConfig): string | undefined {
    const now = new Date();

    switch (schedule.type) {
      case 'interval': {
        if (!schedule.intervalMs) return undefined;
        const next = new Date(now.getTime() + schedule.intervalMs);
        return next.toISOString();
      }

      case 'hourly': {
        const next = new Date(now);
        next.setHours(next.getHours() + 1, schedule.minute ?? 0, 0, 0);
        return next.toISOString();
      }

      case 'daily': {
        const next = new Date(now);
        next.setHours(schedule.hour ?? 9, schedule.minute ?? 0, 0, 0);
        if (next <= now) {
          next.setDate(next.getDate() + 1);
        }
        return next.toISOString();
      }

      case 'weekly': {
        const next = new Date(now);
        const dayOfWeek = schedule.dayOfWeek ?? 1; // Default to Monday
        const currentDay = next.getDay();
        const daysUntil = (dayOfWeek - currentDay + 7) % 7 || 7;
        next.setDate(next.getDate() + daysUntil);
        next.setHours(schedule.hour ?? 9, schedule.minute ?? 0, 0, 0);
        return next.toISOString();
      }

      case 'cron': {
        // Basic cron support — for advanced use, a cron library would be needed
        // For now, fall back to daily behavior
        const cronNext = new Date(now);
        cronNext.setHours(schedule.hour ?? 9, schedule.minute ?? 0, 0, 0);
        if (cronNext <= now) {
          cronNext.setDate(cronNext.getDate() + 1);
        }
        return cronNext.toISOString();
      }

      default:
        return undefined;
    }
  }

  /** Parse a schedule string like "daily at 9am" or "every 2 hours" */
  static parseSchedule(input: string): ScheduleConfig {
    const lower = input.toLowerCase().trim();

    // "every X hours"
    const hoursMatch = lower.match(/every\s+(\d+)\s*hours?/);
    if (hoursMatch) {
      const hours = parseInt(hoursMatch[1], 10);
      return { type: 'interval', intervalMs: hours * 60 * 60 * 1000 };
    }

    // "every X minutes"
    const minsMatch = lower.match(/every\s+(\d+)\s*min(utes?)?/);
    if (minsMatch) {
      const mins = parseInt(minsMatch[1], 10);
      return { type: 'interval', intervalMs: mins * 60 * 1000 };
    }

    // "hourly"
    if (lower === 'hourly') {
      return { type: 'hourly', minute: 0 };
    }

    // "daily at Xam/pm" or "daily at HH:MM"
    const dailyMatch = lower.match(/daily\s*(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/);
    if (dailyMatch) {
      let hour = parseInt(dailyMatch[1], 10);
      const minute = dailyMatch[2] ? parseInt(dailyMatch[2], 10) : 0;
      const ampm = dailyMatch[3];
      if (ampm === 'pm' && hour < 12) hour += 12;
      if (ampm === 'am' && hour === 12) hour = 0;
      return { type: 'daily', hour, minute };
    }

    // "weekly on <day>"
    const weeklyMatch = lower.match(/weekly\s*(?:on\s*)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)?/);
    if (weeklyMatch) {
      const days: Record<string, number> = {
        sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
        thursday: 4, friday: 5, saturday: 6,
      };
      const dayOfWeek = weeklyMatch[1] ? days[weeklyMatch[1]] : 1;
      return { type: 'weekly', dayOfWeek, hour: 9, minute: 0 };
    }

    // "daily" (default to 9am)
    if (lower === 'daily') {
      return { type: 'daily', hour: 9, minute: 0 };
    }

    // Default: daily at 9am
    return { type: 'daily', hour: 9, minute: 0 };
  }

  /** Format a schedule config as a human-readable string */
  static formatSchedule(schedule: ScheduleConfig): string {
    switch (schedule.type) {
      case 'interval': {
        const ms = schedule.intervalMs ?? 0;
        if (ms >= 3600000) return `Every ${Math.round(ms / 3600000)} hour(s)`;
        if (ms >= 60000) return `Every ${Math.round(ms / 60000)} minute(s)`;
        return `Every ${Math.round(ms / 1000)} second(s)`;
      }
      case 'hourly':
        return `Hourly at :${String(schedule.minute ?? 0).padStart(2, '0')}`;
      case 'daily': {
        const h = schedule.hour ?? 9;
        const m = schedule.minute ?? 0;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const displayH = h % 12 || 12;
        return `Daily at ${displayH}:${String(m).padStart(2, '0')} ${ampm}`;
      }
      case 'weekly': {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const day = days[schedule.dayOfWeek ?? 1];
        const h = schedule.hour ?? 9;
        const m = schedule.minute ?? 0;
        const ampm = h >= 12 ? 'PM' : 'AM';
        const displayH = h % 12 || 12;
        return `Weekly on ${day} at ${displayH}:${String(m).padStart(2, '0')} ${ampm}`;
      }
      default:
        return 'Unknown schedule';
    }
  }
}
