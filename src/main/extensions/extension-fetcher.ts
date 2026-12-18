import fs from 'fs/promises';
import path from 'path';

import * as ts from 'typescript';
import { AvailableExtension } from '@common/types';
import { ExtensionMetadata } from '@common/extensions';

import { parseStaticMetadata } from './static-metadata';

import logger from '@/logger';
import { execWithShellPath } from '@/utils/shell';
import { EXTENSIONS_REPOS_CACHE_DIR } from '@/constants';

interface CacheEntry {
  timestamp: number;
  extensions: AvailableExtension[];
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export class ExtensionFetcher {
  private static readonly GITHUB_OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
  private static readonly GITHUB_REPO = /^[A-Za-z0-9_.-]{1,100}$/;

  private cache = new Map<string, CacheEntry>();
  private getAvailableExtensionsPromises = new Map<string, Promise<AvailableExtension[]>>();

  async getAvailableExtensions(repositories: string[], forceRefresh = false): Promise<AvailableExtension[]> {
    const key = [...repositories].sort().join('\n');
    const cached = this.getAvailableExtensionsPromises.get(key);
    if (!forceRefresh && cached) {
      return await cached;
    }

    const promise = this.getAvailableExtensionsInternal(repositories, forceRefresh);
    this.getAvailableExtensionsPromises.set(key, promise);

    try {
      return await promise;
    } catch (error) {
      this.getAvailableExtensionsPromises.delete(key);
      throw error;
    }
  }

  private async getAvailableExtensionsInternal(repositories: string[], forceRefresh: boolean): Promise<AvailableExtension[]> {
    const allExtensions: AvailableExtension[] = [];

    for (const repoUrl of repositories) {
      try {
        const extensions = await this.fetchExtensionsFromRepo(repoUrl, forceRefresh);
        allExtensions.push(...extensions);
      } catch (error) {
        logger.error(`[ExtensionFetcher] Failed to fetch extensions from ${repoUrl}:`, error);
      }
    }

    return allExtensions;
  }

  async fetchExtensionsFromRepo(repoUrl: string, forceRefresh: boolean): Promise<AvailableExtension[]> {
    const cached = this.cache.get(repoUrl);
    const now = Date.now();

    if (!forceRefresh && cached && now - cached.timestamp < CACHE_TTL_MS) {
      logger.debug(`[ExtensionFetcher] Using cached extensions for ${repoUrl}`);
      return cached.extensions;
    }

    try {
      const repoDir = await this.ensureRepoCloned(repoUrl);
      const extensionsPath = this.getExtensionsPath(repoUrl, repoDir);
      const extensions = await this.scanForExtensions(extensionsPath, repoUrl);
      await this.mergeInstallCounts(extensions, extensionsPath, repoDir);

      this.cache.set(repoUrl, {
        timestamp: now,
        extensions,
      });

      logger.info(`[ExtensionFetcher] Fetched ${extensions.length} extension(s) from ${repoUrl}`);
      return extensions;
    } catch (error) {
      if (cached) {
        logger.warn(`[ExtensionFetcher] Fetch failed, returning stale cache for ${repoUrl}`);
        return cached.extensions;
      }
      throw error;
    }
  }

  private async ensureReposCacheDir(): Promise<void> {
    await fs.mkdir(EXTENSIONS_REPOS_CACHE_DIR, { recursive: true });
  }

  private getRepoDirName(repoUrl: string): string {
    try {
      const url = new URL(repoUrl);
      const pathParts = url.pathname.split('/').filter(Boolean);
      if (pathParts.length >= 2) {
        return `${pathParts[0]}-${pathParts[1]}`;
      }
    } catch {
      // fall through
    }
    return repoUrl.replace(/[^a-zA-Z0-9]/g, '-');
  }

  async ensureRepoCloned(repoUrl: string): Promise<string> {
    const cloneUrl = this.getCloneUrl(repoUrl);
    if (!cloneUrl) {
      throw new Error(`Invalid repository URL: ${repoUrl}`);
    }

    const dirName = this.getRepoDirName(repoUrl);
    const repoDir = path.join(EXTENSIONS_REPOS_CACHE_DIR, dirName);

    const dirExists = await this.fileExists(path.join(repoDir, '.git'));

    if (dirExists) {
      try {
        logger.debug(`[ExtensionFetcher] Pulling existing repository cache at ${repoDir}`);
        await execWithShellPath(['git', '-C', repoDir, 'pull'], { cwd: repoDir });
        return repoDir;
      } catch (pullError) {
        logger.warn(`[ExtensionFetcher] git pull failed for ${repoDir}, removing and re-cloning:`, pullError);
        await fs.rm(repoDir, { recursive: true, force: true });
      }
    }

    await this.ensureReposCacheDir();

    const subPath = this.getExtensionSubPath(repoUrl);
    if (subPath) {
      // Only the extension subdirectory is needed - a sparse shallow clone avoids
      // downloading the full repository history and tree (200MB+ for the official repo).
      logger.info(`[ExtensionFetcher] Cloning repository (shallow, sparse) to ${repoDir}`);
      await execWithShellPath(['git', 'clone', '--depth', '1', '--filter=blob:none', '--sparse', cloneUrl, repoDir], {
        cwd: EXTENSIONS_REPOS_CACHE_DIR,
      });
      await execWithShellPath(['git', '-C', repoDir, 'sparse-checkout', 'set', subPath], { cwd: EXTENSIONS_REPOS_CACHE_DIR });
    } else {
      logger.info(`[ExtensionFetcher] Cloning repository (shallow) to ${repoDir}`);
      await execWithShellPath(['git', 'clone', '--depth', '1', cloneUrl, repoDir], { cwd: EXTENSIONS_REPOS_CACHE_DIR });
    }

    return repoDir;
  }

  private getCloneUrl(webUrl: string): string | null {
    try {
      const url = new URL(webUrl);
      if (url.protocol !== 'https:' || url.hostname !== 'github.com') {
        return null;
      }

      const pathParts = url.pathname.split('/').filter(Boolean);
      if (pathParts.length < 2) {
        return null;
      }

      const owner = pathParts[0];
      const repo = pathParts[1].replace(/\.git$/, '');

      if (!ExtensionFetcher.GITHUB_OWNER.test(owner)) {
        return null;
      }
      if (repo === '.' || repo === '..' || !ExtensionFetcher.GITHUB_REPO.test(repo)) {
        return null;
      }

      return `https://github.com/${owner}/${repo}.git`;
    } catch {
      return null;
    }
  }

  private getExtensionSubPath(repoUrl: string): string | null {
    try {
      const url = new URL(repoUrl);
      const pathParts = url.pathname.split('/').filter(Boolean);

      if (pathParts.length > 4 && pathParts[2] === 'tree') {
        return pathParts.slice(4).join('/');
      }

      return null;
    } catch {
      return null;
    }
  }

  getExtensionsPath(repoUrl: string, clonedRepoPath: string): string {
    const subPath = this.getExtensionSubPath(repoUrl);
    if (subPath) {
      return path.join(clonedRepoPath, subPath);
    }
    return clonedRepoPath;
  }

  private async scanForExtensions(extensionsPath: string, repoUrl: string): Promise<AvailableExtension[]> {
    const extensions: AvailableExtension[] = [];

    try {
      const entries = await fs.readdir(extensionsPath, { withFileTypes: true });

      // Check if the repo root itself is a folder-based extension
      const rootIndexTs = path.join(extensionsPath, 'index.ts');
      const rootIndexJs = path.join(extensionsPath, 'index.js');
      const rootPackageJson = path.join(extensionsPath, 'package.json');

      let rootIndexFile: string | null = null;
      if (await this.fileExists(rootIndexTs)) {
        rootIndexFile = rootIndexTs;
      } else if (await this.fileExists(rootIndexJs)) {
        rootIndexFile = rootIndexJs;
      }

      const hasRootPackageJson = await this.fileExists(rootPackageJson);

      if (rootIndexFile && hasRootPackageJson) {
        const metadata = await this.extractMetadataFromLocalFile(rootIndexFile);

        if (metadata) {
          const repoName = this.getRepoName(repoUrl);

          let readmeContent: string | undefined;
          const readmePath = path.join(extensionsPath, 'README.md');
          try {
            const content = await fs.readFile(readmePath, 'utf-8');
            if (content.trim()) {
              readmeContent = content;
            }
          } catch {
            // README.md doesn't exist or can't be read, that's fine
          }

          extensions.push({
            ...metadata,
            id: repoName,
            type: 'folder',
            folder: repoName,
            repositoryUrl: repoUrl,
            hasDependencies: true,
            readmeContent,
          });

          return extensions;
        }
      }

      for (const entry of entries) {
        if (entry.isDirectory()) {
          const indexPathTs = path.join(extensionsPath, entry.name, 'index.ts');
          const indexPathJs = path.join(extensionsPath, entry.name, 'index.js');

          let indexFile: string | null = null;
          if (await this.fileExists(indexPathTs)) {
            indexFile = indexPathTs;
          } else if (await this.fileExists(indexPathJs)) {
            indexFile = indexPathJs;
          }

          if (indexFile) {
            const metadata = await this.extractMetadataFromLocalFile(indexFile);
            const hasDeps = await this.fileExists(path.join(extensionsPath, entry.name, 'package.json'));

            // Try to read README.md for folder-based extensions
            let readmeContent: string | undefined;
            const readmePath = path.join(extensionsPath, entry.name, 'README.md');
            try {
              const content = await fs.readFile(readmePath, 'utf-8');
              if (content.trim()) {
                readmeContent = content;
              }
            } catch {
              // README.md doesn't exist or can't be read, that's fine
            }

            if (metadata) {
              extensions.push({
                ...metadata,
                id: entry.name,
                type: 'folder',
                folder: entry.name,
                repositoryUrl: repoUrl,
                hasDependencies: hasDeps,
                readmeContent,
              });
            }
          }
        } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
          const filePath = path.join(extensionsPath, entry.name);
          const metadata = await this.extractMetadataFromLocalFile(filePath);

          if (metadata) {
            extensions.push({
              ...metadata,
              id: entry.name.replace(/\.(ts|js)$/, ''),
              type: 'single',
              file: entry.name,
              repositoryUrl: repoUrl,
            });
          }
        }
      }
    } catch (error) {
      logger.error(`[ExtensionFetcher] Failed to scan directory ${extensionsPath}:`, error);
    }

    return extensions;
  }

  private async mergeInstallCounts(extensions: AvailableExtension[], extensionsPath: string, repoDir: string): Promise<void> {
    const candidates = [path.join(extensionsPath, 'extensions.json'), path.join(extensionsPath, '..', 'extensions.json')];

    for (const candidate of candidates) {
      const relativePath = path.relative(repoDir, candidate);
      if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
        continue;
      }

      try {
        const content = await fs.readFile(candidate, 'utf-8');
        const registry = JSON.parse(content) as { extensions?: { id?: string; installCount?: number }[] };

        const counts = new Map<string, number>();
        for (const entry of registry.extensions ?? []) {
          if (entry.id && typeof entry.installCount === 'number') {
            counts.set(entry.id, entry.installCount);
          }
        }

        if (counts.size === 0) {
          continue;
        }

        for (const extension of extensions) {
          const installCount = counts.get(extension.id);
          if (installCount !== undefined) {
            extension.installCount = installCount;
          }
        }

        return;
      } catch {
        // Registry file missing or invalid at this location, try the next candidate
      }
    }
  }

  private getRepoName(repoUrl: string): string {
    try {
      const url = new URL(repoUrl);
      const pathParts = url.pathname.split('/').filter(Boolean);
      if (pathParts.length >= 2) {
        return pathParts[1].replace(/\.git$/, '');
      }
    } catch {
      // fall through
    }
    return repoUrl.replace(/[^a-zA-Z0-9]/g, '-');
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  private async extractMetadataFromLocalFile(filePath: string): Promise<ExtensionMetadata | null> {
    try {
      const metadata = await this.getStaticMetadata(filePath);

      if (!metadata) {
        logger.error(`[ExtensionFetcher] No metadata found in ${filePath}`);
        return null;
      }

      return metadata;
    } catch (error) {
      logger.error(`[ExtensionFetcher] Failed to extract metadata from ${filePath}:`, error);
      return null;
    }
  }

  private async getStaticMetadata(filePath: string): Promise<ExtensionMetadata | null> {
    const fileContent = await fs.readFile(filePath, 'utf-8');
    return parseStaticMetadata(ts, filePath, fileContent) as ExtensionMetadata | null;
  }

  private convertToGitHubRawUrl(webUrl: string): string | null {
    try {
      // Match URL with specific path: github.com/{owner}/{repo}/tree/{branch}/{path}
      const matchWithPath = webUrl.match(/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)\/(.+)/);
      if (matchWithPath) {
        const [, owner, repo, branch, path] = matchWithPath;
        return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
      }

      // Match repository root URL: github.com/{owner}/{repo}
      const matchRoot = webUrl.match(/github\.com\/([^/]+)\/([^/]+)\/?$/);
      if (matchRoot) {
        const [, owner, repo] = matchRoot;
        return `https://raw.githubusercontent.com/${owner}/${repo}/main`;
      }

      return null;
    } catch {
      return null;
    }
  }

  getRawUrl(webUrl: string): string | null {
    return this.convertToGitHubRawUrl(webUrl);
  }
}
