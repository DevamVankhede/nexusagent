/**
 * RiskAnalyzer — Flags high-risk nodes in the goal tree
 */

import type { GoalNode } from '@nexusagent/core';

const RISK_KEYWORDS = ['external', 'api', 'auth', 'payment', 'delete', 'send', 'password', 'credential', 'secret'];

export class RiskAnalyzer {
  /**
   * Analyze a goal tree and flag risk nodes
   * @param root - The root GoalNode to analyze
   * @returns Array of risk node IDs
   */
  analyze(root: GoalNode): string[] {
    const riskIds: string[] = [];
    this.walkTree(root, riskIds);
    return riskIds;
  }

  /**
   * Walk the tree recursively, flagging nodes as risk nodes
   * @param node - Current node to check
   * @param riskIds - Accumulator for risk node IDs
   */
  private walkTree(node: GoalNode, riskIds: string[]): void {
    let isRisk = node.is_risk_node;

    // Rule 1: tool_required confidence < 60
    if (node.confidence_required !== undefined && node.confidence_required < 60) {
      isRisk = true;
    }

    // Rule 2: More than 3 children (complex branching)
    if (node.children.length > 3) {
      isRisk = true;
    }

    // Rule 3: Description contains risk keywords
    const descLower = node.description.toLowerCase();
    if (RISK_KEYWORDS.some((kw) => descLower.includes(kw))) {
      isRisk = true;
    }

    if (isRisk) {
      node.is_risk_node = true;
      riskIds.push(node.id);
    }

    for (const child of node.children) {
      this.walkTree(child, riskIds);
    }
  }

  /**
   * Generate a plain-English mitigation strategy for a risk node
   * @param riskNode - The flagged risk node
   * @returns Mitigation strategy string
   */
  generateMitigations(riskNode: GoalNode): string {
    const mitigations: string[] = [];

    if (riskNode.confidence_required !== undefined && riskNode.confidence_required < 60) {
      mitigations.push(`This step requires high confidence (>${riskNode.confidence_required}). Verify skill mastery before proceeding.`);
    }

    if (riskNode.children.length > 3) {
      mitigations.push('This step has many sub-steps. Consider executing them sequentially and verifying each before proceeding.');
    }

    const descLower = riskNode.description.toLowerCase();
    if (descLower.includes('external') || descLower.includes('api')) {
      mitigations.push('External API calls may fail. Implement retry logic and fallback strategies.');
    }
    if (descLower.includes('delete')) {
      mitigations.push('Destructive operation detected. Confirm with user before executing.');
    }
    if (descLower.includes('auth') || descLower.includes('password')) {
      mitigations.push('Authentication step. Ensure credentials are valid and handle auth failures gracefully.');
    }
    if (descLower.includes('payment')) {
      mitigations.push('Financial operation. Double-check all parameters and require user confirmation.');
    }
    if (descLower.includes('send')) {
      mitigations.push('Outgoing communication. Verify recipients and content before sending.');
    }

    if (mitigations.length === 0) {
      mitigations.push('Review this step carefully before execution.');
    }

    return `Mitigation for "${riskNode.title}":\n${mitigations.map((m, i) => `  ${i + 1}. ${m}`).join('\n')}`;
  }
}
