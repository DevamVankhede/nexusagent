# NexusAgent ⚡

**Self-mastering AI agent. 969+ skills. GoalDNA. Mastery Engine.**

Built in TypeScript. Runs anywhere Node.js 20+ runs.

## Quick Start

```bash
npm install -g @devam17/nexusagent
nexus init          # creates nexus.config.json
nexus chat          # start chatting
nexus mastery       # view skill confidence report
nexus catalog       # browse 969 skills
nexus schedule      # manage cron jobs
```

## Configuration (nexus.config.json)

```json
{
  "provider": "anthropic",
  "apiKey": "sk-ant-...",
  "model": "claude-opus-4-6",
  "masteryEngine": true,
  "masteryThreshold": 60,
  "goalDNA": true,
  "memory": "persistent"
}
```

## Providers

| Provider | Models |
|---|---|
| anthropic | claude-opus-4-6, claude-sonnet-4-6 |
| openai | gpt-4o, gpt-4-turbo |
| google | gemini-2.0-flash |
| ollama | llama3, mistral (local) |
| nvidia | nvidia/llama-3.1-nemotron |

## Architecture

```
NexusAgent
├── GoalDNAEngine   — decomposes user intent into sub-goal trees
├── MasteryEngine   — tracks confidence per skill, rewrites low-performers
├── MemoryManager   — working / episodic / semantic tiers with FTS5 search
├── SkillRegistry   — 969+ catalog skills + runtime skills
└── ReActLoop       — reason → act → observe cycle (up to N iterations)
```

## License
MIT
