import { RayfinClient } from '@microsoft/rayfin-client';
import { browserSession } from '@microsoft/rayfin-auth';
import { connectorsService } from '@microsoft/rayfin-connectors';
import { connectorConfigs, type AppConnectorsSchema } from '../lib/connectors';

// When the app is served by Fabric static hosting the API is on the same origin,
// so an empty baseUrl is correct. For `npm run dev`, set VITE_RAYFIN_API_URL
// (run `npx rayfin env --framework vite` after the first deploy).
export const rayfinClient = RayfinClient.create({
  baseUrl: import.meta.env.VITE_RAYFIN_API_URL ?? '',
  publishableKey: import.meta.env.VITE_RAYFIN_PUBLISHABLE_KEY,
  auth: browserSession({ storage: true }),
  services: {
    // "mncu" is a Category A (SQL) connector, so it needs no runtime entry.
    connectors: connectorsService<AppConnectorsSchema>({ configs: connectorConfigs }),
  },
});

export type AppClient = typeof rayfinClient;

export const fabricAuthOptions = {
  workspaceId: import.meta.env.VITE_FABRIC_WORKSPACE_ID,
  projectId: import.meta.env.VITE_FABRIC_ITEM_ID,
  fabricPortalUrl: import.meta.env.VITE_FABRIC_PORTAL_URL ?? 'https://app.fabric.microsoft.com',
  returnOrigin: window.location.origin,
};
