// Connector entity for [gold].[vw_parents] in MNCU_Operational_Hub.
// Parents in use (view) with how many entities roll up to each.
// Columns taken from the Power App's data source metadata. After `rayfin connector add`,
// compare with rayfin/connectors/mncu/metadata.json and adjust optional/max if they differ.
import { entity, role, int, text } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read'])
@entity()
export class Parent extends Source({
  schema: 'gold',
  table: 'vw_parents',
  primaryKey: [],
}) {
  @text({ optional: true })
  parent?: string;

  @int({ optional: true, column: 'entity_count' })
  entityCount?: number;
}
