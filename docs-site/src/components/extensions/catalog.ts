export enum Source {
  Official = 'official',
  Community = 'community',
}

export type Listing = {
  id: string;
  path: string;
  source: Source;
  sourceUrl: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  iconUrl?: string;
  capabilities: string[];
  platforms: string[];
  installs?: number;
  updated: number;
};

export type Extension = Listing & {
  installTarget: string;
  readme?: string;
  rawUrl: string;
};

export const platformNames: Record<string, string> = { linux: 'Linux', macos: 'macOS', windows: 'Windows' };
export const capabilityName = (value: string) => (value === 'ui' ? 'UI' : value.replace(/-/g, ' '));
export const contributeUrl = 'https://github.com/magiksoft/aiderdesk-community-extensions/blob/main/CONTRIBUTING.md';

export enum Sort {
  Popular = 'popular',
  Updated = 'updated',
  Name = 'name',
}

export const filterCatalog = (listings: Listing[], params: URLSearchParams) => {
  const query = params.get('q') ?? '';
  const words = query.trim().toLowerCase().split(/\s+/);
  const source = params.get('source') ?? '';
  const capability = params.get('capability') ?? '';
  const platform = params.get('platform') ?? '';
  const sort = params.get('sort') ?? Sort.Popular;
  const results = listings
    .filter((item) => {
      if (source && source !== item.source) return false;
      if (platform && item.platforms.length && !item.platforms.includes(platform)) return false;
      if (capability && !item.capabilities.includes(capability)) return false;
      const text = [item.name, item.id, item.author, item.description, ...item.capabilities].join(' ').toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => {
      const diff = sort === Sort.Updated ? b.updated - a.updated : sort === Sort.Name ? 0 : (b.installs ?? -1) - (a.installs ?? -1);
      return diff || a.name.localeCompare(b.name, 'en');
    });

  return { query, source, capability, platform, sort, results };
};

export const readmeUrl = (extension: Extension) => (value: string, key: string) => {
  const image = key === 'src';
  const base = image ? extension.rawUrl : extension.sourceUrl.replace('/tree/', '/blob/');
  if (!URL.canParse(value, `${base}/README.md`)) return undefined;
  const url = new URL(value, `${base}/README.md`);
  if (url.protocol !== 'https:' || (image && url.hostname !== 'raw.githubusercontent.com')) return undefined;
  return url.href;
};
