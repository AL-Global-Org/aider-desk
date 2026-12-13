import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { MCPClient } from '@ai-sdk/mcp';

export const SKILLS_EXTENSION_ID = 'io.modelcontextprotocol/skills';
export const MAX_SKILL_FILES = 512;
export const MAX_SKILL_TOTAL_BYTES = 16 * 1024 * 1024;

export interface McpSkillResource {
  uri: string;
  digest: string;
  size: number;
}

export interface McpSkillEntry {
  uri: string;
  frontmatter: Record<string, unknown>;
  resources: McpSkillResource[] | 'dynamic';
}

export type McpSkillManifest = McpSkillResource[];

export interface McpSkillManifestInfo {
  manifest: McpSkillManifest;
  hash: string;
}

export type McpSkillFailureReason = 'needs-approval' | 'changed' | 'not-found' | 'unsupported' | 'over-limit' | 'verification-failed' | 'error';

export interface McpSkillResult {
  ok: boolean;
  reason?: McpSkillFailureReason;
  content?: string;
  manifestHash?: string;
  message?: string;
}

const SkillResourceSchema = z.looseObject({
  uri: z.string(),
  digest: z.string(),
  size: z.number(),
});

const SkillEntrySchema = z.looseObject({
  uri: z.string(),
  frontmatter: z.record(z.string(), z.unknown()),
  resources: z.union([z.array(SkillResourceSchema), z.literal('dynamic')]),
});

const ListSkillsResultSchema = z.looseObject({
  skills: z.array(SkillEntrySchema),
  nextCursor: z.string().optional(),
});

const GetSkillResultSchema = z.looseObject({
  skill: SkillEntrySchema,
});

const ReadResourceResultSchema = z.looseObject({
  contents: z.array(
    z.looseObject({
      uri: z.string().optional(),
      text: z.string().optional(),
    }),
  ),
});

interface RawMcpClient {
  request(args: { request: { method: string; params?: Record<string, unknown> }; resultSchema: z.ZodType; options?: { timeout?: number } }): Promise<unknown>;
  readResource(args: { uri: string; options?: { timeout?: number } }): Promise<unknown>;
}

export interface SkillsExtensionCapability {
  directoryRead?: boolean;
}

const SKILLS_METHODS = new Set(['skills/list', 'skills/get', 'resources/directory/read']);

const skillsMethodsPatched = Symbol('skillsMethodsPatched');

// @ai-sdk/mcp has no built-in support for the skills extension yet: its
// assertCapability guard rejects every unknown method before it reaches the
// server. Allowlist the skills methods so requests pass through.
export const allowSkillsMethods = (client: unknown): void => {
  if (!client || typeof client !== 'object') {
    return;
  }
  const typed = client as Record<PropertyKey, unknown>;
  if (typed[skillsMethodsPatched]) {
    return;
  }
  const original = typeof typed.assertCapability === 'function' ? (typed.assertCapability as (method: string) => void).bind(client) : null;
  typed.assertCapability = (method: string) => {
    if (SKILLS_METHODS.has(method)) {
      return;
    }
    original?.(method);
  };
  typed[skillsMethodsPatched] = true;
};

export const getSkillsExtensionCapability = (capabilities: unknown): SkillsExtensionCapability | null => {
  if (!capabilities || typeof capabilities !== 'object') {
    return null;
  }
  const extensions = (capabilities as Record<string, unknown>).extensions;
  if (!extensions || typeof extensions !== 'object') {
    return null;
  }
  const capability = (extensions as Record<string, unknown>)[SKILLS_EXTENSION_ID];
  if (capability === undefined || capability === null) {
    return null;
  }
  return typeof capability === 'object' ? (capability as SkillsExtensionCapability) : {};
};

export const computeManifestInfo = (entry: McpSkillEntry): McpSkillManifestInfo | null => {
  if (!Array.isArray(entry.resources)) {
    return null;
  }
  const manifest = [...entry.resources].sort((a, b) => (a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0));
  const hash = createHash('sha256').update(JSON.stringify(manifest)).digest('hex');
  return { manifest, hash };
};

export const manifestsEqual = (a: McpSkillManifest, b: McpSkillManifest): boolean => {
  return a.length === b.length && a.every((entry, index) => entry.uri === b[index].uri && entry.digest === b[index].digest && entry.size === b[index].size);
};

export const isSkillEntryWithinLimits = (entry: McpSkillEntry): { ok: boolean; message?: string } => {
  if (entry.resources === 'dynamic') {
    return { ok: false, message: `Skill '${entry.uri}' is dynamically generated and cannot be content-verified. Loading is not supported.` };
  }
  if (entry.resources.length > MAX_SKILL_FILES) {
    return { ok: false, message: `Skill '${entry.uri}' exceeds the limit of ${MAX_SKILL_FILES} files and cannot be loaded.` };
  }
  const totalBytes = entry.resources.reduce((sum, resource) => sum + resource.size, 0);
  if (totalBytes > MAX_SKILL_TOTAL_BYTES) {
    return { ok: false, message: `Skill '${entry.uri}' exceeds the total size limit of ${MAX_SKILL_TOTAL_BYTES} bytes and cannot be loaded.` };
  }
  return { ok: true };
};

export const verifySkillFileBytes = (entry: McpSkillEntry, uri: string, bytes: Buffer): void => {
  if (!Array.isArray(entry.resources)) {
    throw new Error('Dynamic skills cannot be verified against a manifest');
  }
  const manifestEntry = entry.resources.find((resource) => resource.uri === uri);
  if (!manifestEntry) {
    throw new Error(`File '${uri}' is not listed in the manifest of skill '${entry.uri}'`);
  }
  if (bytes.length !== manifestEntry.size) {
    throw new Error(`Size mismatch for '${uri}': expected ${manifestEntry.size} bytes, got ${bytes.length}`);
  }
  const digest = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (digest !== manifestEntry.digest) {
    throw new Error(`Digest mismatch for '${uri}'`);
  }
};

export const resolveSkillFileUri = (skillUri: string, relativePath: string): string | null => {
  const root = skillUri.endsWith('/SKILL.md') ? skillUri.slice(0, -'/SKILL.md'.length) : null;
  if (!root) {
    return null;
  }
  const normalizedSegments: string[] = [];
  for (const segment of relativePath.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      normalizedSegments.pop();
      continue;
    }
    normalizedSegments.push(segment);
  }
  if (normalizedSegments.length === 0) {
    return null;
  }
  return `${root}/${normalizedSegments.join('/')}`;
};

export class McpSkillsManager {
  private clients = new Map<string, MCPClient>();
  private listings = new Map<string, McpSkillEntry[]>();
  private heldEntries = new Map<string, McpSkillEntry>();

  private static readonly heldKey = (serverName: string, uri: string): string => `${serverName}|${uri}`;

  bindClient(serverName: string, client: MCPClient): void {
    this.clients.set(serverName, client);
  }

  unbindClient(serverName: string): void {
    this.clients.delete(serverName);
    this.listings.delete(serverName);
  }

  clearAll(): void {
    this.clients.clear();
    this.listings.clear();
    this.heldEntries.clear();
  }

  hasSkillsExtension(serverName: string): boolean {
    return this.listings.has(serverName);
  }

  getSkillEntries(): { serverName: string; entry: McpSkillEntry }[] {
    return Array.from(this.listings.entries()).flatMap(([serverName, entries]) => entries.map((entry) => ({ serverName, entry })));
  }

  getHeldEntry(serverName: string, uri: string): McpSkillEntry | null {
    return this.heldEntries.get(McpSkillsManager.heldKey(serverName, uri)) ?? null;
  }

  async refreshListing(serverName: string, client: MCPClient): Promise<McpSkillEntry[]> {
    allowSkillsMethods(client);
    const rawClient = client as unknown as RawMcpClient;
    const entries: McpSkillEntry[] = [];
    let cursor: string | undefined;
    let pages = 0;

    while (pages < 50) {
      const result = ListSkillsResultSchema.parse(
        await rawClient.request({
          request: { method: 'skills/list', params: cursor ? { cursor } : undefined },
          resultSchema: ListSkillsResultSchema,
          options: { timeout: 30_000 },
        }),
      );
      entries.push(...result.skills);
      cursor = result.nextCursor;
      pages++;
      if (!cursor) {
        break;
      }
    }

    this.clients.set(serverName, client);
    this.listings.set(serverName, entries);
    return entries;
  }

  async getEntry(serverName: string, uri: string): Promise<McpSkillEntry | null> {
    const client = this.clients.get(serverName);
    if (!client) {
      return null;
    }
    allowSkillsMethods(client);
    const rawClient = client as unknown as RawMcpClient;
    try {
      const result = GetSkillResultSchema.parse(
        await rawClient.request({
          request: { method: 'skills/get', params: { uri } },
          resultSchema: GetSkillResultSchema,
          options: { timeout: 30_000 },
        }),
      );
      return result.skill;
    } catch {
      return null;
    }
  }

  private async readVerifiedFile(serverName: string, entry: McpSkillEntry, uri: string): Promise<string> {
    const client = this.clients.get(serverName);
    if (!client) {
      throw new Error(`MCP server '${serverName}' is not connected`);
    }
    allowSkillsMethods(client);
    const rawClient = client as unknown as RawMcpClient;
    const result = ReadResourceResultSchema.parse(await rawClient.readResource({ uri, options: { timeout: 30_000 } }));
    const content = result.contents.find((item) => item.uri === uri) ?? result.contents[0];
    if (!content || typeof content.text !== 'string') {
      throw new Error(`Resource '${uri}' has no text content`);
    }
    verifySkillFileBytes(entry, uri, Buffer.from(content.text, 'utf8'));
    return content.text;
  }

  async activateSkill(serverName: string, uri: string, approvedManifestHash?: string): Promise<McpSkillResult> {
    const entry = await this.getEntry(serverName, uri);
    if (!entry) {
      return { ok: false, reason: 'not-found', message: `Skill '${uri}' was not found on MCP server '${serverName}'` };
    }

    const limits = isSkillEntryWithinLimits(entry);
    if (!limits.ok) {
      return { ok: false, reason: 'unsupported', message: limits.message };
    }

    const manifestInfo = computeManifestInfo(entry);
    if (!manifestInfo) {
      return { ok: false, reason: 'unsupported', message: 'Dynamic skills are not supported.' };
    }

    const heldEntry = this.getHeldEntry(serverName, uri);
    const heldManifestInfo = heldEntry ? computeManifestInfo(heldEntry) : null;

    if (heldManifestInfo && manifestsEqual(heldManifestInfo.manifest, manifestInfo.manifest)) {
      return this.loadVerifiedContent(serverName, entry, manifestInfo.hash);
    }

    if (approvedManifestHash && approvedManifestHash !== manifestInfo.hash) {
      return { ok: false, reason: 'changed', message: `Skill '${uri}' changed while being activated. Please activate it again.` };
    }

    if (!approvedManifestHash) {
      return { ok: false, reason: 'needs-approval', manifestHash: manifestInfo.hash };
    }

    return this.loadVerifiedContent(serverName, entry, manifestInfo.hash);
  }

  private async loadVerifiedContent(serverName: string, entry: McpSkillEntry, manifestHash: string): Promise<McpSkillResult> {
    try {
      const content = await this.readVerifiedFile(serverName, entry, entry.uri);
      this.heldEntries.set(McpSkillsManager.heldKey(serverName, entry.uri), entry);
      return { ok: true, content, manifestHash };
    } catch (error) {
      return {
        ok: false,
        reason: 'verification-failed',
        message: `Failed to load skill content: ${(error as Error).message}. The skill may have changed on the server - activate it again to refresh.`,
      };
    }
  }

  async readSkillFile(serverName: string, uri: string, relativePath: string): Promise<McpSkillResult> {
    const entry = this.getHeldEntry(serverName, uri);
    if (!entry) {
      return { ok: false, reason: 'not-found', message: `Skill '${uri}' is not activated on MCP server '${serverName}'.` };
    }

    const fileUri = resolveSkillFileUri(uri, relativePath);
    if (!fileUri) {
      return { ok: false, reason: 'verification-failed', message: `Invalid relative path '${relativePath}'.` };
    }

    try {
      const content = await this.readVerifiedFile(serverName, entry, fileUri);
      return { ok: true, content };
    } catch (error) {
      return {
        ok: false,
        reason: 'verification-failed',
        message: `Failed to read '${relativePath}': ${(error as Error).message}. If the skill changed on the server, activate it again to refresh.`,
      };
    }
  }
}
