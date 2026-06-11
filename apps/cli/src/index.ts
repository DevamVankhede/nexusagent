/**
 * NexusAgent CLI — Command-line interface for NexusAgent
 */

import { Command } from 'commander';
import { readFile, writeFile, mkdir, readdir, stat } from 'fs/promises';
import { NexusConfigSchema } from '@nexusagent/core';
import { createProvider } from '@nexusagent/core';
import { MemoryManager } from '@nexusagent/memory';
import { MasteryEngine } from '@nexusagent/mastery';
import { GoalDNAEngine } from '@nexusagent/goaldna';
import { SkillRegistry, createDefaultSkills, SkillCatalog } from '@nexusagent/skills';
import { ReActLoop, NexusAgent } from '@nexusagent/core';
import { NexusGateway, TelegramGateway } from '@nexusagent/gateway';
import EventEmitter from 'eventemitter3';
import * as readline from 'readline';
import { join, relative, extname, isAbsolute } from 'path';
import { TaskScheduler } from '@nexusagent/scheduler';
import type { ScheduleConfig } from '@nexusagent/scheduler';

const program = new Command();

program
  .name('nexus')
  .description('NexusAgent — The self-mastering AI agent')
  .version('1.0.0');

// ─── nexus init ────────────────────────────────────────

program
  .command('init')
  .description('Create nexus.config.json template in current directory')
  .action(async () => {
    const template = JSON.stringify({
      provider: 'anthropic',
      apiKey: 'YOUR_API_KEY_HERE',
      model: 'claude-sonnet-4-6',
      masteryEngine: true,
      masteryThreshold: 60,
      goalDNA: true,
      memory: 'persistent',
      channels: ['cli'],
      gateway: { port: 7432, host: 'localhost', auth: true },
      logging: { level: 'info', file: '.nexus/nexus.log' },
    }, null, 2);

    await writeFile('nexus.config.json', template, 'utf-8');
    await mkdir('.nexus/mastery', { recursive: true });
    await mkdir('.nexus/goals', { recursive: true });
    await mkdir('.nexus/memory/episodes', { recursive: true });

    console.log('Created nexus.config.json');
    console.log('Edit it to add your API key, then run: nexus start');
  });

// ─── nexus start ───────────────────────────────────────

program
  .command('start')
  .description('Start the NexusAgent gateway daemon')
  .action(async () => {
    const config = await loadConfig();
    if (!config) return;

    const bus = new EventEmitter();
    const llm = createProvider(config);
    const memory = MemoryManager.create(config);
    const mastery = MasteryEngine.create(llm, bus, config);
    const goaldna = GoalDNAEngine.create(llm);
    const registry = new SkillRegistry();

    createDefaultSkills(config, bus, memory, mastery, goaldna, llm).forEach(s => registry.register(s));

    const loop = new ReActLoop(llm, registry, goaldna, memory, bus, config);

    const gateway = new NexusGateway(config, memory, mastery, goaldna, registry);
    gateway.setAgentRunner((input: string) => loop.run(input));

    await gateway.start();
  });

// ─── nexus telegram ────────────────────────────────────

program
  .command('telegram')
  .description('Start the Telegram bot gateway')
  .action(async () => {
    const config = await loadConfig();
    if (!config) return;

    const agent = new NexusAgent(config);
    const gateway = new TelegramGateway(config);
    gateway.setAgentRunner(input => agent.run(input));
    await gateway.start();
  });

// ─── nexus chat ────────────────────────────────────────

program
  .command('chat')
  .description('Interactive chat REPL')
  .action(async () => {
    const config = await loadConfig();
    if (!config) return;

    const bus = new EventEmitter();
    const llm = createProvider(config);
    const memory = MemoryManager.create(config);
    const mastery = MasteryEngine.create(llm, bus, config);
    const goaldna = GoalDNAEngine.create(llm);
    const registry = new SkillRegistry();

    createDefaultSkills(config, bus, memory, mastery, goaldna, llm).forEach(s => registry.register(s));

    const loop = new ReActLoop(llm, registry, goaldna, memory, bus, config);

    console.log('NexusAgent Chat (type "exit" to quit)');
    console.log('─'.repeat(40));

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

    const prompt = (): void => {
      rl.question('\n> ', async (answer: string) => {
        if (answer.trim().toLowerCase() === 'exit') {
          rl.close();
          return;
        }

        try {
          const result = await loop.run(answer, (chunk: string) => {
            process.stdout.write(chunk);
          });
          if (!result.success) {
            console.log('\n[Agent finished with partial result]');
          }
          console.log(`\n[Goal: ${result.goal_id} | Skills: ${result.skill_calls.length} | Time: ${result.total_time_ms}ms]`);

          // Auto-save conversation to episodic memory (fire-and-forget)
          memory.remember(
            `User: ${answer} | Agent: ${result.output.slice(0, 300)} | Skills used: ${result.skill_calls.map(s => s.skill).join(', ') || 'none'}`,
            'episodic',
            ['conversation', 'auto'],
            'chat',
          ).catch(() => {});
        } catch (error: unknown) {
          const err = error as Error;
          console.error(`Error: ${err.message}`);
        }

        prompt();
      });
    };

    prompt();
  });

// ─── nexus mastery status ──────────────────────────────

const masteryCmd = program.command('mastery').description('Mastery Engine commands');

masteryCmd
  .command('status')
  .description('Show all skills with confidence levels')
  .action(async () => {
    const config = await loadConfig();
    if (!config) return;

    const bus = new EventEmitter();
    const llm = createProvider(config);
    const mastery = MasteryEngine.create(llm, bus, config);
    const records = await mastery.getAllRecords();

    const skills = Object.values(records).sort((a, b) => b.confidence - a.confidence);

    console.log('┌─────────────────────────────────────────────────┐');
    console.log('│  NexusAgent Mastery Dashboard                    │');
    console.log('├─────────────────┬──────────────┬────────────────┤');
    console.log('│ Skill           │ Confidence   │ Status         │');
    console.log('├─────────────────┼──────────────┼────────────────┤');

    for (const skill of skills) {
      const filled = Math.round(skill.confidence / 10);
      const empty = 10 - filled;
      const bar = '█'.repeat(filled) + '░'.repeat(empty);
      const status = skill.confidence >= 90 ? 'MASTERED' : skill.confidence >= 70 ? 'IMPROVING' : skill.confidence >= 50 ? 'WATCH' : 'DEGRADED';
      const name = skill.name.padEnd(15).slice(0, 15);
      console.log(`│ ${name} │ ${bar} ${String(skill.confidence).padStart(3)}│ ${status.padEnd(14)} │`);
    }

    console.log('└─────────────────┴──────────────┴────────────────┘');

    if (skills.length === 0) {
      console.log('No skill records found. Run some tasks first.');
    }
  });

masteryCmd
  .command('report')
  .description('Generate and display weekly mastery report')
  .action(async () => {
    const config = await loadConfig();
    if (!config) return;

    const bus = new EventEmitter();
    const llm = createProvider(config);
    const mastery = MasteryEngine.create(llm, bus, config);
    const report = await mastery.generateReport();

    console.log(report.summary);
    for (const skill of report.skills) {
      const filled = Math.round(skill.confidence / 10);
      const empty = 10 - filled;
      const bar = '█'.repeat(filled) + '░'.repeat(empty);
      const emoji = skill.status === 'mastered' ? '✅' : skill.status === 'improving' ? '📈' : '⚠️';
      console.log(`${emoji} ${skill.name.padEnd(20)} ${bar} ${skill.confidence}/100  (${skill.confidence_delta > 0 ? '+' : ''}${skill.confidence_delta})  ${skill.status.toUpperCase()}`);
    }
  });

masteryCmd
  .command('reset <name>')
  .description('Reset skill confidence to 50')
  .action(async (name: string) => {
    const config = await loadConfig();
    if (!config) return;

    const bus = new EventEmitter();
    const llm = createProvider(config);
    const mastery = MasteryEngine.create(llm, bus, config);
    await mastery.setConfidence(name, 50);
    console.log(`Reset ${name} confidence to 50`);
  });

masteryCmd
  .command('override <name> <score>')
  .description('Manually set a skill confidence score')
  .action(async (name: string, score: string) => {
    const config = await loadConfig();
    if (!config) return;

    const bus = new EventEmitter();
    const llm = createProvider(config);
    const mastery = MasteryEngine.create(llm, bus, config);
    await mastery.setConfidence(name, parseInt(score, 10));
    console.log(`Set ${name} confidence to ${score}`);
  });

// ─── nexus memory search ───────────────────────────────

const memoryCmd = program.command('memory').description('Memory commands');

memoryCmd
  .command('search <query>')
  .description('Search all memory tiers')
  .action(async (query: string) => {
    const config = await loadConfig();
    if (!config) return;

    const memory = MemoryManager.create(config);
    const result = await memory.recall({ q: query, tier: 'all', limit: 10 });

    if (result.entries.length === 0) {
      console.log('No memories found matching that query.');
      return;
    }

    for (const entry of result.entries) {
      console.log(`[${entry.tier}] ${entry.content.slice(0, 200)}`);
      console.log(`  ID: ${entry.id} | Tags: ${entry.tags.join(', ')} | ${entry.created_at}`);
    }
  });

// ─── nexus analyze ────────────────────────────────────────

program
  .command('analyze [path]')
  .description('Analyze a project directory with AI')
  .option('-d, --depth <n>', 'Max directory depth', '3')
  .option('-q, --question <q>', 'Specific question about the project')
  .action(async (targetPath: string | undefined, opts: { depth: string; question?: string }) => {
    const config = await loadConfig();
    if (!config) return;

    const projectDir = targetPath
      ? (isAbsolute(targetPath) ? targetPath : join(process.cwd(), targetPath))
      : process.cwd();
    const maxDepth = parseInt(opts.depth, 10);

    console.log(`🔍 Analyzing: ${projectDir}`);
    console.log('─'.repeat(50));

    // 1. Scan file tree
    const fileTree: string[] = [];
    const fileStats: { ext: string; count: number; totalSize: number }[] = [];
    const extMap = new Map<string, { count: number; totalSize: number }>();
    const skipDirs = new Set(['node_modules', '.git', 'dist', 'build', '__pycache__', '.next', 'coverage', 'vendor', 'venv', '.venv']);

    async function scanDir(dir: string, depth: number): Promise<void> {
      if (depth > maxDepth) return;
      try {
        const entries = await readdir(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith('.') && entry.name !== '.env') continue;
          if (skipDirs.has(entry.name)) continue;
          const fullPath = join(dir, entry.name);
          const relPath = relative(projectDir, fullPath).replace(/\\/g, '/');
          if (entry.isDirectory()) {
            fileTree.push(`${'  '.repeat(depth)}${entry.name}/`);
            await scanDir(fullPath, depth + 1);
          } else {
            fileTree.push(`${'  '.repeat(depth)}${entry.name}`);
            const ext = extname(entry.name).toLowerCase() || '(no ext)';
            try {
              const s = await stat(fullPath);
              const cur = extMap.get(ext) ?? { count: 0, totalSize: 0 };
              extMap.set(ext, { count: cur.count + 1, totalSize: cur.totalSize + s.size });
            } catch { /* skip */ }
          }
        }
      } catch { /* permission denied */ }
    }

    await scanDir(projectDir, 0);

    // 2. Read key config files
    const keyFiles = ['package.json', 'tsconfig.json', 'Cargo.toml', 'go.mod', 'requirements.txt', 'pyproject.toml', 'pom.xml', 'build.gradle', 'Makefile', 'Dockerfile', 'docker-compose.yml', '.env.example', 'README.md'];
    const fileContents: Record<string, string> = {};
    for (const kf of keyFiles) {
      try {
        const content = await readFile(join(projectDir, kf), 'utf-8');
        fileContents[kf] = content.slice(0, 3000);
      } catch { /* not found */ }
    }

    // 3. Build analysis prompt
    const extSummary = Array.from(extMap.entries())
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 15)
      .map(([ext, s]) => `${ext}: ${s.count} files (${(s.totalSize / 1024).toFixed(0)} KB)`)
      .join('\n');

    const treeStr = fileTree.slice(0, 200).join('\n');
    const filesStr = Object.entries(fileContents).map(([name, content]) => `\n### ${name}\n\`\`\`\n${content}\n\`\`\``).join('\n');

    const question = opts.question ?? 'Provide a comprehensive analysis of this project: tech stack, architecture, code quality, potential issues, and improvement suggestions.';

    const prompt = `Analyze this project and answer: ${question}

## File Structure (top-level)
\`\`\`
${treeStr}
\`\`\`

## File Type Summary
${extSummary}

## Key Configuration Files
${filesStr}

Provide your analysis covering:
1. **Tech Stack**: Languages, frameworks, libraries
2. **Architecture**: How the project is structured
3. **Code Quality**: Patterns, anti-patterns, concerns
4. **Dependencies**: Notable or problematic deps
5. **Potential Issues**: Security, performance, maintainability
6. **Recommendations**: Specific improvements`;

    // 4. Call LLM
    const bus = new EventEmitter();
    const llm = createProvider(config);

    console.log('🧠 Sending to LLM for analysis...\n');

    try {
      await llm.stream(
        [{ role: 'user', content: prompt }],
        (chunk: string) => process.stdout.write(chunk),
        { system: 'You are a senior software architect analyzing a codebase. Be specific, actionable, and concise.', max_tokens: 4096, temperature: 0.3 },
      );
      console.log('\n');
    } catch (error: unknown) {
      const err = error as Error;
      console.error(`\nAnalysis failed: ${err.message}`);
    }
  });

// ─── nexus catalog ──────────────────────────────────────

const catalogCmd = program.command('catalog').description('Skill catalog commands (961 skills)');

catalogCmd
  .command('list')
  .description('List all available catalog skills')
  .option('-c, --category <cat>', 'Filter by category')
  .option('-l, --limit <n>', 'Max results', '50')
  .action(async (opts: { category?: string; limit: string }) => {
    const catalog = new SkillCatalog();
    const skills = await catalog.list();
    const filtered = opts.category
      ? skills.filter(s => s.category === opts.category)
      : skills;
    const limit = parseInt(opts.limit, 10);

    console.log(`📚 Skill Catalog: ${skills.length} skills indexed\n`);
    for (const skill of filtered.slice(0, limit)) {
      const cat = skill.category ? `[${skill.category}]` : '';
      console.log(`  ${skill.name.padEnd(40)} ${cat} ${skill.description.slice(0, 60)}`);
    }
    if (filtered.length > limit) {
      console.log(`\n  ... and ${filtered.length - limit} more. Use --limit to see more.`);
    }
  });

catalogCmd
  .command('search <query>')
  .description('Search skills by keyword')
  .option('-l, --limit <n>', 'Max results', '20')
  .action(async (query: string, opts: { limit: string }) => {
    const catalog = new SkillCatalog();
    const results = await catalog.search(query, parseInt(opts.limit, 10));

    if (results.length === 0) {
      console.log(`No skills found matching "${query}"`);
      return;
    }

    console.log(`🔍 Found ${results.length} skills matching "${query}":\n`);
    for (const skill of results) {
      const cat = skill.category ? `[${skill.category}]` : '';
      console.log(`  ${skill.name.padEnd(40)} ${cat} ${skill.description.slice(0, 60)}`);
    }
  });

catalogCmd
  .command('view <name>')
  .description('View full content of a skill')
  .action(async (name: string) => {
    const catalog = new SkillCatalog();
    const skill = await catalog.load(name);

    if (!skill) {
      console.log(`Skill "${name}" not found. Use "catalog search" to find skills.`);
      return;
    }

    console.log(`📖 ${skill.name} (${skill.category ?? 'uncategorized'})\n`);
    console.log(skill.content);
  });

catalogCmd
  .command('count')
  .description('Show total skill count')
  .action(async () => {
    const catalog = new SkillCatalog();
    const count = await catalog.count();
    console.log(`📚 ${count} skills indexed in catalog`);
  });

// ─── nexus schedule ────────────────────────────────────

const scheduleCmd = program.command('schedule').description('Task scheduler — automate recurring tasks');

scheduleCmd
  .command('add <name> <schedule> <prompt...>')
  .description('Add a recurring task (e.g. schedule add "daily-report" "daily at 9am" "generate daily summary")')
  .action(async (name: string, scheduleStr: string, promptParts: string[]) => {
    const scheduler = new TaskScheduler();
    await scheduler.load();
    const schedule = TaskScheduler.parseSchedule(scheduleStr);
    const prompt = promptParts.join(' ');
    const task = await scheduler.add(name, prompt, schedule);
    console.log(`✓ Scheduled "${name}"`);
    console.log(`  Schedule: ${TaskScheduler.formatSchedule(schedule)}`);
    console.log(`  Prompt:   ${prompt}`);
    console.log(`  Next run: ${task.nextRun ? new Date(task.nextRun).toLocaleString() : 'unknown'}`);
    console.log(`  ID:       ${task.id}`);
  });

scheduleCmd
  .command('list')
  .description('List all scheduled tasks')
  .action(async () => {
    const scheduler = new TaskScheduler();
    await scheduler.load();
    const tasks = scheduler.list();
    if (tasks.length === 0) {
      console.log('No scheduled tasks. Add one with: nexus schedule add <name> <schedule> <prompt>');
      console.log('');
      console.log('Examples:');
      console.log('  nexus schedule add "morning-brief" "daily at 9am" "summarize my tasks for today"');
      console.log('  nexus schedule add "hourly-check" "every 2 hours" "check server status"');
      console.log('  nexus schedule add "weekly-report" "weekly on friday" "generate weekly progress report"');
      return;
    }
    console.log(`\n📋 Scheduled Tasks (${tasks.length}):\n`);
    for (const task of tasks) {
      const status = task.enabled ? '🟢' : '⚪';
      const nextRun = task.nextRun ? new Date(task.nextRun).toLocaleString() : 'N/A';
      const lastRun = task.lastRun ? new Date(task.lastRun).toLocaleString() : 'never';
      console.log(`${status} ${task.name}`);
      console.log(`   Schedule:  ${TaskScheduler.formatSchedule(task.schedule)}`);
      console.log(`   Prompt:    ${task.prompt}`);
      console.log(`   Next run:  ${nextRun}`);
      console.log(`   Last run:  ${lastRun}`);
      console.log(`   ID:        ${task.id}`);
      console.log('');
    }
  });

scheduleCmd
  .command('remove <id>')
  .description('Remove a scheduled task by ID')
  .action(async (id: string) => {
    const scheduler = new TaskScheduler();
    await scheduler.load();
    // Allow partial ID match
    const tasks = scheduler.list();
    const match = tasks.find(t => t.id === id || t.id.startsWith(id) || t.name === id);
    if (!match) {
      console.error(`Task "${id}" not found.`);
      return;
    }
    const removed = await scheduler.remove(match.id);
    if (removed) {
      console.log(`✓ Removed task "${match.name}"`);
    } else {
      console.error(`Failed to remove task "${match.name}"`);
    }
  });

scheduleCmd
  .command('toggle <id>')
  .description('Enable or disable a scheduled task')
  .action(async (id: string) => {
    const scheduler = new TaskScheduler();
    await scheduler.load();
    const tasks = scheduler.list();
    const match = tasks.find(t => t.id === id || t.id.startsWith(id) || t.name === id);
    if (!match) {
      console.error(`Task "${id}" not found.`);
      return;
    }
    const newState = !match.enabled;
    await scheduler.toggle(match.id, newState);
    console.log(`${newState ? '🟢 Enabled' : '⚪ Disabled'} task "${match.name}"`);
  });

scheduleCmd
  .command('run <id>')
  .description('Manually run a scheduled task now')
  .action(async (id: string) => {
    const config = await loadConfig();
    if (!config) return;

    const scheduler = new TaskScheduler();
    await scheduler.load();
    const tasks = scheduler.list();
    const match = tasks.find(t => t.id === id || t.id.startsWith(id) || t.name === id);
    if (!match) {
      console.error(`Task "${id}" not found.`);
      return;
    }

    console.log(`▶ Running task "${match.name}": ${match.prompt}`);
    console.log('─'.repeat(40));

    // Set up the same pipeline as chat
    const provider = createProvider(config);
    const bus = new EventEmitter();
    const memory = MemoryManager.create(config);
    const mastery = MasteryEngine.create(provider, bus, config);
    const goaldna = GoalDNAEngine.create(provider);
    const registry = new SkillRegistry();
    createDefaultSkills(config, bus, memory, mastery, goaldna, provider).forEach(s => registry.register(s));
    const loop = new ReActLoop(provider, registry, goaldna, memory, bus, config);

    const result = await loop.run(match.prompt, (chunk: string) => {
      process.stdout.write(chunk);
    });
    console.log(`\n[Goal: ${result.goal_id} | Skills: ${result.skill_calls.length} | Time: ${result.total_time_ms}ms]`);
  });

scheduleCmd
  .command('daemon')
  .description('Start the scheduler daemon (runs scheduled tasks in background)')
  .action(async () => {
    const config = await loadConfig();
    if (!config) return;

    const provider = createProvider(config);
    const bus = new EventEmitter();
    const memory = MemoryManager.create(config);
    const mastery = MasteryEngine.create(provider, bus, config);
    const goaldna = GoalDNAEngine.create(provider);
    const registry = new SkillRegistry();
    createDefaultSkills(config, bus, memory, mastery, goaldna, provider).forEach(s => registry.register(s));

    const scheduler = new TaskScheduler();
    await scheduler.load();

    scheduler.setExecutor(async (task) => {
      const loop = new ReActLoop(provider, registry, goaldna, memory, bus, config);
      console.log(`\n[${new Date().toLocaleString()}] ▶ Running "${task.name}": ${task.prompt}`);
      const result = await loop.run(task.prompt, (chunk: string) => {
        process.stdout.write(chunk);
      });
      console.log(`\n[Goal: ${result.goal_id} | Skills: ${result.skill_calls.length} | Time: ${result.total_time_ms}ms]\n`);
      return result.output;
    });

    await scheduler.start();
    const tasks = scheduler.list().filter(t => t.enabled);
    console.log(`🕐 Scheduler daemon started (${tasks.length} active task(s))`);
    console.log('   Press Ctrl+C to stop\n');
    for (const task of tasks) {
      console.log(`   🟢 ${task.name} — ${TaskScheduler.formatSchedule(task.schedule)} — Next: ${task.nextRun ? new Date(task.nextRun).toLocaleString() : 'unknown'}`);
    }

    // Keep process alive
    process.on('SIGINT', () => {
      console.log('\nScheduler daemon stopped.');
      scheduler.stop();
      process.exit(0);
    });
  });

// ─── Helper ────────────────────────────────────────────

async function loadConfig() {
  try {
    const raw = await readFile('nexus.config.json', 'utf-8');
    const parsed = JSON.parse(raw);
    return NexusConfigSchema.parse(parsed);
  } catch (error: unknown) {
    const err = error as Error;
    console.error(`Failed to load nexus.config.json: ${err.message}`);
    console.error('Run "nexus init" to create a config file.');
    return null;
  }
}

program.parse();
