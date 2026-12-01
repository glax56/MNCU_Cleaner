// Connector entity for [gold].[dim_client_attributes] in MNCU_Operational_Hub.
// Pick lists for Industry and Client_Type.
// Columns taken from the Power App's data source metadata. After `rayfin connector add`,
// compare with rayfin/connectors/mncu/metadata.json and adjust optional/max if they differ.
import { entity, role, boolean, int, text } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read', 'create'])
@entity()
export class DimClientAttribute extends Source({
  schema: 'gold',
  table: 'dim_client_attributes',
  primaryKey: ['dimId'],
}) {
  @int({ column: 'dim_id' })
  dimId!: number;

  @text({ optional: true, column: 'dim_type', max: 50 })
  dimType?: string;

  @text({ optional: true, column: 'dim_value', max: 255 })
  dimValue?: string;

  @int({ optional: true, column: 'sort_order' })
  sortOrder?: number;

  @boolean({ optional: true, column: 'is_active' })
  isActive?: boolean;
}
