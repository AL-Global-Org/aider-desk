import { execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ts from 'typescript';

import {
  AIDER_DESK_COMMUNITY_EXTENSIONS_REPO_URLS,
  AIDER_DESK_EXTENSIONS_REPO_URL,
} from '../../../packages/common/src/extension-repositories';
import { parseStaticMetadata } from '../../../src/main/extensions/static-metadata';
import { Source, type Extension } from '../../src/components/extensions/catalog';

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  }).trim();

const isFile = (file: string) => lstatSync(file, { throwIfNoEntry: false })?.isFile();
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter((item): item is string => typeof item === 'string' && !!item))] : [];

const installCounts = (file: string) => {
  const counts = new Map<string, number>();
  if (isFile(file)) {
    const registry = JSON.parse(readFileSync(file, 'utf8'));
    for (const entry of registry.extensions ?? []) {
      if (Number.isSafeInteger(entry.installCount) && entry.installCount >= 0) counts.set(entry.id, entry.installCount);
    }
  }
  return counts;
};

export const scanRepository = (directory: string, url: string, source: Source): Extension[] => {
  const repo = new URL(url).pathname.split('/').filter(Boolean);
  const [owner, name, , branch = 'main', ...subpath] = repo;
  const prefix = [owner, name].join('/');
  const base = `https://github.com/${prefix}`;
  const official = source === Source.Official;
  const counts = installCounts(join(directory, official ? '..' : '.', 'extensions.json'));
  const extensions: Extension[] = [];
  const ids = new Set<string>();
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const folder = entry.isDirectory();
    const file = join(directory, entry.name);
    const index = folder
      ? ['index.ts', 'index.js'].map((item) => join(file, item)).find(isFile)
      : entry.isFile() && /\.[jt]s$/.test(entry.name) && file;
    if (!index) continue;
    const id = folder ? entry.name : entry.name.slice(0, -3);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(id) || ids.has(id)) throw new Error(`Invalid or duplicate extension ID: ${id}`);
    const metadata = parseStaticMetadata(ts, index, readFileSync(index, 'utf8'));
    if (!metadata) {
      console.warn(`No static metadata in ${index}`);
      continue;
    }
    ids.add(id);
    const path = [...subpath, entry.name].join('/');
    const sourceUrl = `${base}/${folder ? 'tree' : 'blob'}/${branch}/${path}`;
    const rawUrl = `https://raw.githubusercontent.com/${prefix}/${branch}/${path}`;
    const readme = join(file, 'README.md');
    const icon = metadata.iconUrl;
    extensions.push({
      id,
      source,
      sourceUrl,
      rawUrl,
      path: official ? `/extensions/official/${id}` : `/extensions/community/${prefix}/${id}`,
      installTarget: official ? id : folder ? sourceUrl : rawUrl,
      name: metadata.name,
      version: metadata.version,
      description: typeof metadata.description === 'string' ? metadata.description : '',
      author: typeof metadata.author === 'string' ? metadata.author : undefined,
      iconUrl: typeof icon === 'string' && icon.startsWith('https://raw.githubusercontent.com/') ? icon : undefined,
      capabilities: [...new Set(strings(metadata.capabilities).map((cap) => (cap === 'ui-elements' ? 'ui' : cap)))],
      platforms: strings(metadata.supportedOS),
      installs: counts.get(id),
      updated: Number(git(directory, 'log', '-1', '--format=%ct', '--', entry.name)) || 0,
      readme: folder && isFile(readme) ? readFileSync(readme, 'utf8') : undefined,
    });
  }
  return extensions;
};

const loadCommunity = (cache: string, url: string): Extension[] => {
  const repo = new URL(url);
  if (repo.origin !== 'https://github.com' || !/^\/[\w.-]+\/[\w.-]+\/?$/.test(repo.pathname))
    throw new Error(`Unsupported repository: ${url}`);
  const snapshot = join(cache, `${encodeURIComponent(repo.pathname)}.json`);
  const checkout = mkdtempSync(join(cache, 'checkout-'));
  try {
    git(cache, 'clone', '--quiet', '--depth=100', '--branch=main', '--single-branch', url, checkout);
    const extensions = scanRepository(checkout, url, Source.Community);
    writeFileSync(snapshot, JSON.stringify(extensions));
    return extensions;
  } catch (error) {
    console.warn(`Could not refresh ${url}. Using the last available catalog.`, error);
    return isFile(snapshot) ? JSON.parse(readFileSync(snapshot, 'utf8')) : [];
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
};

export const loadCatalog = (siteDir: string): Extension[] => {
  const cache = join(siteDir, '.extension-cache');
  mkdirSync(cache, { recursive: true });
  return [
    ...scanRepository(join(siteDir, '../packages/extensions/extensions'), AIDER_DESK_EXTENSIONS_REPO_URL, Source.Official),
    ...AIDER_DESK_COMMUNITY_EXTENSIONS_REPO_URLS.flatMap((url) => loadCommunity(cache, url)),
  ];
};
