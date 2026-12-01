// Connector "mncu": the MNCU_Operational_Hub SQL database in Fabric (schema "gold").
// Keep the name "mncu" identical here, in rayfin/rayfin.yml and in src/lib/connectors.ts.
import type { GraphQLBackedConnector } from '@microsoft/rayfin-connector-fabric-graphql';
import type { ConnectorConfig } from '@microsoft/rayfin-connectors';

import { ReviewQueue } from './ReviewQueue.js';
import { Entity } from './Entity.js';
import { Parent } from './Parent.js';
import { ReviewStats } from './ReviewStats.js';
import { MasterRemapped } from './MasterRemapped.js';
import { ReviewDecision } from './ReviewDecision.js';
import { ParentOverride } from './ParentOverride.js';
import { NameOverride } from './NameOverride.js';
import { DimClientAttribute } from './DimClientAttribute.js';

export { ReviewQueue } from './ReviewQueue.js';
export { Entity } from './Entity.js';
export { Parent } from './Parent.js';
export { ReviewStats } from './ReviewStats.js';
export { MasterRemapped } from './MasterRemapped.js';
export { ReviewDecision } from './ReviewDecision.js';
export { ParentOverride } from './ParentOverride.js';
export { NameOverride } from './NameOverride.js';
export { DimClientAttribute } from './DimClientAttribute.js';

export const connectorConfig = {
  connector: 'fabric-sqldatabase',
  operations: ['read', 'create', 'update'],
  entities: {
    ReviewQueue,
    Entity,
    Parent,
    ReviewStats,
    MasterRemapped,
    ReviewDecision,
    ParentOverride,
    NameOverride,
    DimClientAttribute,
  },
} as const satisfies ConnectorConfig;

export type MncuSchema = GraphQLBackedConnector<
  {
    ReviewQueue: typeof ReviewQueue;
    Entity: typeof Entity;
    Parent: typeof Parent;
    ReviewStats: typeof ReviewStats;
    MasterRemapped: typeof MasterRemapped;
    ReviewDecision: typeof ReviewDecision;
    ParentOverride: typeof ParentOverride;
    NameOverride: typeof NameOverride;
    DimClientAttribute: typeof DimClientAttribute;
  },
  typeof connectorConfig
>;
