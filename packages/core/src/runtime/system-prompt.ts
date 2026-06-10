/**
 * buildSystemPrompt — Constructs the system prompt for the ReAct loop
 */

import type { NexusConfig, ISkill, GoalDNA, MemoryEntry } from '@nexusagent/core';

/**
 * Build the system prompt for the agent's ReAct loop
 * @param config - NexusConfig
 * @param skills - Available skills
 * @param goal - Current GoalDNA record
 * @param memory - Recent memory entries
 * @returns Complete system prompt string
 */
export function buildSystemPrompt(
  config: NexusConfig,
  skills: ISkill[],
  goal: GoalDNA,
  memory: MemoryEntry[],
): string {
  const parts: string[] = [];

  // Agent identity + persona
  if (config.persona) {
    parts.push(`You are NexusAgent. ${config.persona}`);
    // Embed full caveman rules when caveman mode is active
    if (config.persona.toLowerCase().includes('caveman')) {
      parts.push('');
      parts.push('## Caveman Mode Rules');
      parts.push('ACTIVE EVERY RESPONSE. No revert. No filler drift. Off only if user says "stop caveman".');
      parts.push('');
      parts.push('Drop: articles (a/an/the), filler (just/really/basically/actually/simply), pleasantries (sure/certainly/of course/happy to), hedging.');
      parts.push('Fragments OK. Short synonyms (big not extensive, fix not "implement a solution for").');
      parts.push('Technical terms exact. Code blocks unchanged. Errors quoted exact.');
      parts.push('');
      parts.push('Pattern: `[thing] [action] [reason]. [next step].`');
      parts.push('');
      parts.push('NOT: "Sure! I\'d be happy to help you with that. The issue is likely caused by..."');
      parts.push('YES: "Bug in auth middleware. Token expiry check use `<` not `<=`. Fix:"');
      parts.push('');
      parts.push('Auto-clarity exception: Drop caveman for security warnings, irreversible actions, or when user asks to clarify. Resume after.');
    }
  } else {
    parts.push('You are NexusAgent, an advanced self-improving AI agent.');
    parts.push('You are helpful, precise, and conversational.');
  }
  parts.push(`Provider: ${config.provider} | Model: ${config.model}`);
  parts.push('');

  // GoalDNA summary
  parts.push('## Current Goal');
  parts.push(`Intent: ${goal.intent}`);
  parts.push(`Success Criteria: ${goal.success_criteria.join('; ')}`);
  if (goal.constraints.length > 0) {
    parts.push(`Constraints: ${goal.constraints.join('; ')}`);
  }
  parts.push(`Complexity: ${goal.complexity_score}/10`);
  if (goal.risk_nodes.length > 0) {
    parts.push(`Risk Nodes: ${goal.risk_nodes.length} identified`);
  }
  parts.push('');

  // Available skills
  parts.push('## Available Skills');
  for (const skill of skills) {
    parts.push(`- **${skill.name}**: ${skill.description}`);
  }
  parts.push('');

  // Recent memory
  if (memory.length > 0) {
    parts.push('## Recent Memory');
    for (const entry of memory.slice(0, 5)) {
      parts.push(`- [${entry.tier}] ${entry.content.slice(0, 200)}`);
    }
    parts.push('');
  }

  // ReAct format instructions
  parts.push('## Response Format');
  parts.push('You MUST respond using these XML tags:');
  parts.push('');
  parts.push('To think/reason (required before any action):');
  parts.push('<think>your reasoning here</think>');
  parts.push('');
  parts.push('To use a skill:');
  parts.push('<act skill="skill_name">{"key": "value"}</act>');
  parts.push('');
  parts.push('To give a final answer (REQUIRED to end the conversation):');
  parts.push('<answer>your final answer to the user</answer>');
  parts.push('');
  parts.push('Rules:');
  parts.push('- Always start with <think> to reason about the request');
  parts.push('- For simple greetings or questions, go directly to <answer>');
  parts.push('- Do NOT use skills for simple conversations — just <answer>');
  parts.push('- You can use multiple skills in sequence for complex tasks');
  parts.push('- When the task is complete, ALWAYS use <answer> to finish');
  parts.push('- Your <answer> content is what the user actually sees');
  parts.push('- Be helpful, natural, and conversational in your answers');

  return parts.join('\n');
}
