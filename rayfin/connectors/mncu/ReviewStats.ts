// Connector entity for [gold].[vw_review_stats] in MNCU_Operational_Hub.
// Single-row counters for the headers (view).
// Columns taken from the Power App's data source metadata. After `rayfin connector add`,
// compare with rayfin/connectors/mncu/metadata.json and adjust optional/max if they differ.
import { entity, role, int } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read'])
@entity()
export class ReviewStats extends Source({
  schema: 'gold',
  table: 'vw_review_stats',
  primaryKey: [],
}) {
  @int({ optional: true, column: 'stats_id' })
  statsId?: number;

  @int({ optional: true })
  pending?: number;

  @int({ optional: true })
  decided?: number;

  @int({ optional: true })
  entities?: number;

  @int({ optional: true, column: 'active_overrides' })
  activeOverrides?: number;

  @int({ optional: true, column: 'override_rows' })
  overrideRows?: number;
}
