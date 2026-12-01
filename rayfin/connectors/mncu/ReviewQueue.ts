// Connector entity for [gold].[vw_review_queue] in MNCU_Operational_Hub.
// Review queue (view): one row per raw name waiting for, or already given, a human decision.
// Columns taken from the Power App's data source metadata. After `rayfin connector add`,
// compare with rayfin/connectors/mncu/metadata.json and adjust optional/max if they differ.
import { entity, role, date, decimal, int, text } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read'])
@entity()
export class ReviewQueue extends Source({
  schema: 'gold',
  table: 'vw_review_queue',
  primaryKey: [],
}) {
  @text({ optional: true, column: 'pair_key' })
  pairKey?: string;

  @text({ optional: true, column: 'name_key' })
  nameKey?: string;

  @text({ optional: true, column: 'run_id' })
  runId?: string;

  @text({ optional: true, column: 'Name_Raw' })
  nameRaw?: string;

  @text({ optional: true, column: 'Name_Trimmed' })
  nameTrimmed?: string;

  @text({ optional: true, column: 'proposed_clean' })
  proposedClean?: string;

  @text({ optional: true, column: 'matched_key' })
  matchedKey?: string;

  @decimal({ optional: true })
  score?: number;

  @text({ optional: true, column: 'runner_up' })
  runnerUp?: string;

  @decimal({ optional: true, column: 'runner_up_score' })
  runnerUpScore?: number;

  @decimal({ optional: true })
  margin?: number;

  @int({ optional: true, column: 'needs_review' })
  needsReview?: number;

  @int({ optional: true, column: 'tie_for_best' })
  tieForBest?: number;

  @int({ optional: true, column: 'ml_recommended' })
  mlRecommended?: number;

  @text({ optional: true, column: 'review_reason' })
  reviewReason?: string;

  @date({ optional: true, column: 'queued_at' })
  queuedAt?: Date;

  @text({ optional: true, column: 'agent_note' })
  agentNote?: string;

  @text({ optional: true, column: 'suggested_parent' })
  suggestedParent?: string;

  @int({ optional: true, column: 'decision_id' })
  decisionId?: number;

  @text({ optional: true, column: 'human_decision' })
  humanDecision?: string;

  @text({ optional: true, column: 'match_choice' })
  matchChoice?: string;

  @text({ optional: true, column: 'final_clean' })
  finalClean?: string;

  @text({ optional: true, column: 'final_parent' })
  finalParent?: string;

  @text({ optional: true, column: 'final_industry' })
  finalIndustry?: string;

  @text({ optional: true, column: 'final_client_type' })
  finalClientType?: string;

  @text({ optional: true, column: 'reviewer_note' })
  reviewerNote?: string;

  @text({ optional: true, column: 'reviewed_by' })
  reviewedBy?: string;

  @date({ optional: true, column: 'reviewed_at' })
  reviewedAt?: Date;

  @date({ optional: true, column: 'processed_at' })
  processedAt?: Date;

  @int({ optional: true, column: 'Source_Count' })
  sourceCount?: number;
}
