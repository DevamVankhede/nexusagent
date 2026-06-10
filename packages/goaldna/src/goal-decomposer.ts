/**
 * GoalDecomposer — Breaks a GoalObject into a tree of sub-goals
 */

import { v4 as uuidv4 } from 'uuid';
import type { ILLMClient, GoalObject, GoalNode } from '@nexusagent/core';

const DECOMPOSE_PROMPT = `You are a goal decomposer for an AI agent. Given a goal, break it into a tree of sub-goals.

Return ONLY valid JSON with this structure:
{
  "title": "root goal title",
  "description": "detailed description",
  "tool_required": "optional skill name needed",
  "confidence_required": 70,
  "is_risk_node": false,
  "risk_reason": null,
  "success_criteria": "what must be true for this to succeed",
  "children": [
    {
      "title": "sub-goal title",
      "description": "sub-goal description",
      "tool_required": "optional",
      "confidence_required": 60,
      "is_risk_node": false,
      "risk_reason": null,
      "success_criteria": "criteria",
      "children": []
    }
  ]
}

Break complex goals into 2-5 sub-goals. Simple goals may have no children.
confidence_required is 0-100 indicating how confident the agent needs to be.
Mark nodes as is_risk_node=true if they involve external APIs, file deletion, auth, or payments.
Return ONLY the JSON.`;

export class GoalDecomposer {
  private llmClient: ILLMClient;

  /**
   * @param llmClient - LLM client for decomposition
   */
  constructor(llmClient: ILLMClient) {
    this.llmClient = llmClient;
  }

  /**
   * Decompose a GoalObject into a tree of GoalNodes
   * @param goal - The parsed goal object
   * @returns Root GoalNode with nested children
   */
  async decompose(goal: GoalObject): Promise<GoalNode> {
    try {
      const response = await this.llmClient.complete([
        { role: 'system', content: DECOMPOSE_PROMPT },
        { role: 'user', content: JSON.stringify(goal) },
      ], { temperature: 0.3, max_tokens: 1500 });

      const cleaned = response.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(cleaned);
      return this.assignIds(parsed);
    } catch {
      // Fallback: create a simple single-node tree
      return {
        id: uuidv4(),
        title: goal.intent,
        description: goal.intent,
        children: [],
        is_risk_node: false,
        status: 'pending',
        success_criteria: goal.success_criteria.join('; '),
      };
    }
  }

  /**
   * Recursively assign UUIDs to all nodes in the tree
   * @param node - Raw parsed node from LLM
   * @returns GoalNode with IDs assigned
   */
  private assignIds(node: Record<string, unknown>): GoalNode {
    const children = Array.isArray(node.children)
      ? (node.children as Record<string, unknown>[]).map((c) => this.assignIds(c))
      : [];

    return {
      id: uuidv4(),
      title: String(node.title ?? 'Untitled'),
      description: String(node.description ?? ''),
      children,
      tool_required: node.tool_required ? String(node.tool_required) : undefined,
      confidence_required: typeof node.confidence_required === 'number' ? node.confidence_required : undefined,
      is_risk_node: Boolean(node.is_risk_node),
      risk_reason: node.risk_reason ? String(node.risk_reason) : undefined,
      status: 'pending',
      success_criteria: String(node.success_criteria ?? 'Completed successfully'),
    };
  }
}
