// Connector wiring, owned by the app (no "@generated" marker, so `rayfin connector add`
// prints its suggested wiring instead of overwriting this file).
import type { ConnectorConfigs } from '@microsoft/rayfin-connectors';
import {
  connectorConfig as mncuConfig,
  type MncuSchema,
} from '../../rayfin/connectors/mncu/schema';

export type AppConnectorsSchema = {
  mncu: MncuSchema;
};

export const connectorConfigs = {
  mncu: mncuConfig,
} satisfies ConnectorConfigs<AppConnectorsSchema>;
