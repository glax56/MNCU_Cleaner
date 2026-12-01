// Connector entity for [gold].[vw_entities] in MNCU_Operational_Hub.
// Master entities (view): one row per clean name with its effective parent.
// Columns taken from the Power App's data source metadata. After `rayfin connector add`,
// compare with rayfin/connectors/mncu/metadata.json and adjust optional/max if they differ.
import { entity, role, int, text } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read'])
@entity()
export class Entity extends Source({
  schema: 'gold',
  table: 'vw_entities',
  primaryKey: [],
}) {
  @text({ optional: true, column: 'Name_Clean' })
  nameClean?: string;

  @text({ optional: true, column: 'Effective_Parent' })
  effectiveParent?: string;

  @text({ optional: true, column: 'Mapped_Parent' })
  mappedParent?: string;

  @text({ optional: true, column: 'Industry' })
  industry?: string;

  @text({ optional: true, column: 'Client_Type' })
  clientType?: string;

  @int({ optional: true, column: 'raw_count' })
  rawCount?: number;

  @int({ optional: true, column: 'has_override' })
  hasOverride?: number;
}
