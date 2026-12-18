import type { LoadContext, Plugin } from '@docusaurus/types';
import { loadCatalog } from './catalog';
import type { Extension } from '../../src/components/extensions/catalog';

export const extensionsPlugin = ({ siteDir }: LoadContext): Plugin<Extension[]> => ({
  name: 'extension-marketplace',
  getPathsToWatch: () => [
    `${siteDir}/../packages/extensions/extensions/*.{ts,js}`,
    `${siteDir}/../packages/extensions/extensions/*/{index.ts,index.js,README.md}`,
    `${siteDir}/../packages/extensions/extensions.json`,
  ],
  loadContent: () => loadCatalog(siteDir),
  async contentLoaded({ content, actions: { addRoute, createData } }) {
    const listings = content.map(({ readme, rawUrl, installTarget, ...listing }) => listing);
    addRoute({
      path: '/extensions',
      exact: true,
      component: '@site/src/components/extensions/Marketplace.tsx',
      modules: { listings: await createData('catalog.json', listings) },
    });
    for (const extension of content) {
      const related = listings
        .filter((item) => item.path !== extension.path && item.capabilities.some((cap) => extension.capabilities.includes(cap)))
        .sort((a, b) => (b.installs ?? 0) - (a.installs ?? 0))
        .slice(0, 3);
      addRoute({
        path: extension.path,
        exact: true,
        component: '@site/src/components/extensions/ExtensionDetails.tsx',
        modules: { data: await createData(`${extension.path.slice(1)}.json`, { extension, related }) },
      });
    }
  },
});
