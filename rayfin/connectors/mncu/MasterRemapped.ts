// Connector entity for [gold].[vw_master_remapped] in MNCU_Operational_Hub.
// Raw names with their original and effective clean name (view).
// Columns taken from the Power App's data source metadata. After `rayfin connector add`,
// compare with rayfin/connectors/mncu/metadata.json and adjust optional/max if they differ.
import { entity, role, date, text } from '@microsoft/rayfin-core';
import { Source } from '@microsoft/rayfin-connectors';

@role('authenticated', ['read'])
@entity()
export class MasterRemapped extends Source({
  schema: 'gold',
  table: 'vw_master_remapped',
  primaryKey: [],
}) {
  @text({ optional: true, column: 'Name_Raw' })
  nameRaw?: string;

  @text({ optional: true, column: 'Name_Clean' })
  nameClean?: string;

  @text({ optional: true, column: 'True_Parent' })
  trueParent?: string;

  @text({ optional: true, column: 'Industry' })
  industry?: string;

  @text({ optional: true, column: 'Client_Type' })
  clientType?: string;

  @text({ optional: true })
  source?: string;

  @text({ optional: true, column: 'approval_status' })
  approvalStatus?: string;

  @date({ optional: true, column: 'loaded_at' })
  loadedAt?: Date;

  @date({ optional: true, column: 'last_verified_date' })
  lastVerifiedDate?: Date;

  @text({ optional: true, column: 'Name_Clean_Effective' })
  nameCleanEffective?: string;
}
