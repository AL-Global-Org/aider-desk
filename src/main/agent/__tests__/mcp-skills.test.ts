import { createHash } from 'node:crypto';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  allowSkillsMethods,
  computeManifestInfo,
  getSkillsExtensionCapability,
  isSkillEntryWithinLimits,
  manifestsEqual,
  McpSkillsManager,
  resolveSkillFileUri,
  verifySkillFileBytes,
  type McpSkillEntry,
  type McpSkillResource,
} from '../mcp-skills';

const digestOf = (text: string): string => `sha256:${createHash('sha256').update(text, 'utf8').digest('hex')}`;

const makeSkillEntry = (name: string, files: Record<string, string> = {}): McpSkillEntry => {
  const skillMd = `---\nname: ${name}\ndescription: ${name} skill\n---\n\nInstructions for ${name}\n`;
  const allFiles: Record<string, string> = { '/SKILL.md': skillMd, ...files };
  const resources: McpSkillResource[] = Object.entries(allFiles).map(([relativePath, content]) => ({
    uri: `skill://${name}${relativePath}`,
    digest: digestOf(content),
    size: Buffer.from(content, 'utf8').length,
  }));
  return {
    uri: `skill://${name}/SKILL.md`,
    frontmatter: { name, description: `${name} skill` },
    resources,
  };
};

const makeFileContents = (entry: McpSkillEntry, files: Record<string, string> = {}): Map<string, string> => {
  const contents = new Map<string, string>();
  if (Array.isArray(entry.resources)) {
    for (const resource of entry.resources) {
      const relativePath = resource.uri.replace(`skill://${entry.frontmatter.name as string}`, '');
      contents.set(
        resource.uri,
        files[relativePath] ??
          (relativePath === '/SKILL.md'
            ? `---\nname: ${entry.frontmatter.name}\ndescription: ${entry.frontmatter.description}\n---\n\nInstructions for ${entry.frontmatter.name}\n`
            : ''),
      );
    }
  }
  return contents;
};

const makeMockClient = (fileContents: Map<string, string>, skills: McpSkillEntry[]) => {
  return {
    request: async ({ request }: { request: { method: string; params?: { uri?: string; cursor?: string } } }) => {
      if (request.method === 'skills/list') {
        return { skills, nextCursor: undefined };
      }
      if (request.method === 'skills/get') {
        const entry = skills.find((skill) => skill.uri === request.params?.uri);
        if (!entry) {
          throw Object.assign(new Error('Invalid params'), { code: -32602 });
        }
        return { skill: entry };
      }
      throw new Error(`Unknown method: ${request.method}`);
    },
    readResource: async ({ uri }: { uri: string }) => {
      const text = fileContents.get(uri);
      if (text === undefined) {
        throw Object.assign(new Error('Invalid params'), { code: -32602 });
      }
      return { contents: [{ uri, mimeType: 'text/markdown', text }] };
    },
  };
};

describe('mcp-skills pure helpers', () => {
  describe('getSkillsExtensionCapability', () => {
    it('detects the skills extension in capabilities', () => {
      expect(getSkillsExtensionCapability({ extensions: { 'io.modelcontextprotocol/skills': { directoryRead: true } } })).toEqual({ directoryRead: true });
      expect(getSkillsExtensionCapability({ extensions: { 'io.modelcontextprotocol/skills': {} } })).toEqual({});
    });

    it('returns null when the extension is not declared', () => {
      expect(getSkillsExtensionCapability(undefined)).toBeNull();
      expect(getSkillsExtensionCapability({})).toBeNull();
      expect(getSkillsExtensionCapability({ extensions: {} })).toBeNull();
      expect(getSkillsExtensionCapability({ extensions: { 'io.modelcontextprotocol/other': {} } })).toBeNull();
    });
  });

  describe('manifest helpers', () => {
    it('computes stable manifest hashes regardless of order', () => {
      const entry = makeSkillEntry('demo', { '/refs/a.md': 'A' });
      const info = computeManifestInfo(entry);
      const reversed: McpSkillEntry = { ...entry, resources: [...(entry.resources as McpSkillResource[])].reverse() };
      const reversedInfo = computeManifestInfo(reversed);

      expect(info?.hash).toBe(reversedInfo?.hash);
      expect(manifestsEqual(info!.manifest, reversedInfo!.manifest)).toBe(true);
    });

    it('detects manifest changes', () => {
      const entry = makeSkillEntry('demo', { '/refs/a.md': 'A' });
      const changed = makeSkillEntry('demo', { '/refs/a.md': 'CHANGED' });

      expect(manifestsEqual(computeManifestInfo(entry)!.manifest, computeManifestInfo(changed)!.manifest)).toBe(false);
    });
  });

  describe('isSkillEntryWithinLimits', () => {
    it('rejects dynamic skills', () => {
      const result = isSkillEntryWithinLimits({ uri: 'skill://x/SKILL.md', frontmatter: {}, resources: 'dynamic' });
      expect(result.ok).toBe(false);
    });

    it('accepts entries within limits', () => {
      const result = isSkillEntryWithinLimits(makeSkillEntry('demo'));
      expect(result.ok).toBe(true);
    });
  });

  describe('verifySkillFileBytes', () => {
    it('passes for matching bytes', () => {
      const entry = makeSkillEntry('demo');
      const skillMd = (entry.resources as McpSkillResource[])[0];
      const text = '---\nname: demo\ndescription: demo skill\n---\n\nInstructions for demo\n';
      expect(() => verifySkillFileBytes(entry, skillMd.uri, Buffer.from(text, 'utf8'))).not.toThrow();
    });

    it('rejects size and digest mismatches', () => {
      const entry = makeSkillEntry('demo');
      const skillMd = (entry.resources as McpSkillResource[])[0];
      expect(() => verifySkillFileBytes(entry, skillMd.uri, Buffer.from('tampered', 'utf8'))).toThrow(/mismatch/i);
      expect(() => verifySkillFileBytes(entry, 'skill://demo/unlisted.md', Buffer.from('x', 'utf8'))).toThrow(/not listed/i);
    });
  });

  describe('resolveSkillFileUri', () => {
    it('resolves relative paths against the skill root', () => {
      expect(resolveSkillFileUri('skill://pdf-processing/SKILL.md', 'templates/invoice.md')).toBe('skill://pdf-processing/templates/invoice.md');
      expect(resolveSkillFileUri('skill://pdf-processing/SKILL.md', './refs/./a.md')).toBe('skill://pdf-processing/refs/a.md');
    });

    it('keeps traversal attempts inside the skill namespace', () => {
      expect(resolveSkillFileUri('skill://demo/SKILL.md', '../../etc/passwd')).toBe('skill://demo/etc/passwd');
      expect(resolveSkillFileUri('skill://demo/SKILL.md', '../sibling/file.md')).toBe('skill://demo/sibling/file.md');
    });

    it('returns null for invalid inputs', () => {
      expect(resolveSkillFileUri('skill://demo/SKILL.md', '.')).toBeNull();
      expect(resolveSkillFileUri('https://demo/file.md', 'a.md')).toBeNull();
    });
  });
});

describe('allowSkillsMethods', () => {
  it('lets skills methods through while delegating other methods to the original guard', () => {
    const rejected: string[] = [];
    const client = {
      assertCapability(method: string): void {
        if (method === 'tools/list') {
          return;
        }
        rejected.push(method);
        throw new Error(`rejected ${method}`);
      },
    };

    allowSkillsMethods(client);

    client.assertCapability('skills/list');
    client.assertCapability('skills/get');
    client.assertCapability('resources/directory/read');
    client.assertCapability('tools/list');
    expect(rejected).toEqual([]);

    expect(() => client.assertCapability('prompts/list')).toThrow();
    expect(rejected).toEqual(['prompts/list']);
  });

  it('is idempotent and does not double-wrap', () => {
    const client = { assertCapability: () => undefined };
    allowSkillsMethods(client);
    const patched = client.assertCapability;
    allowSkillsMethods(client);
    expect(client.assertCapability).toBe(patched);
  });

  it('tolerates clients without assertCapability', () => {
    expect(() => allowSkillsMethods({})).not.toThrow();
    expect(() => allowSkillsMethods(null)).not.toThrow();
  });
});

describe('McpSkillsManager', () => {
  let manager: McpSkillsManager;
  let client: ReturnType<typeof makeMockClient>;
  let entry: McpSkillEntry;
  let fileContents: Map<string, string>;

  const supportingFiles = { '/refs/guide.md': 'Guide contents' };

  beforeEach(() => {
    manager = new McpSkillsManager();
    entry = makeSkillEntry('demo', supportingFiles);
    fileContents = makeFileContents(entry, supportingFiles);
    client = makeMockClient(fileContents, [entry]);
  });

  describe('refreshListing', () => {
    it('lists skills and binds the client', async () => {
      const entries = await manager.refreshListing('docs', client as never);

      expect(entries).toHaveLength(1);
      expect(manager.getSkillEntries()).toEqual([{ serverName: 'docs', entry }]);
      expect(manager.hasSkillsExtension('docs')).toBe(true);
    });

    it('unbinding removes the listing', async () => {
      await manager.refreshListing('docs', client as never);
      manager.unbindClient('docs');

      expect(manager.hasSkillsExtension('docs')).toBe(false);
      expect(manager.getSkillEntries()).toEqual([]);
    });
  });

  describe('activateSkill', () => {
    beforeEach(async () => {
      await manager.refreshListing('docs', client as never);
    });

    it('requires approval on first activation', async () => {
      const result = await manager.activateSkill('docs', entry.uri);

      expect(result.ok).toBe(false);
      expect(result.reason).toBe('needs-approval');
      expect(result.manifestHash).toBeTruthy();
    });

    it('loads and verifies content after approval', async () => {
      const approval = await manager.activateSkill('docs', entry.uri);
      const result = await manager.activateSkill('docs', entry.uri, approval.manifestHash);

      expect(result.ok).toBe(true);
      expect(result.content).toContain('Instructions for demo');
      expect(manager.getHeldEntry('docs', entry.uri)).toBeTruthy();
    });

    it('skips approval when the same manifest is already held', async () => {
      const approval = await manager.activateSkill('docs', entry.uri);
      await manager.activateSkill('docs', entry.uri, approval.manifestHash);

      const result = await manager.activateSkill('docs', entry.uri);
      expect(result.ok).toBe(true);
      expect(result.content).toContain('Instructions for demo');
    });

    it('rejects a stale approval hash when the manifest changed', async () => {
      const approval = await manager.activateSkill('docs', entry.uri);

      const changed = makeSkillEntry('demo', { '/refs/guide.md': 'Guide contents CHANGED' });
      await manager.refreshListing('docs', makeMockClient(makeFileContents(changed), [changed]) as never);

      const result = await manager.activateSkill('docs', entry.uri, approval.manifestHash);
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('changed');
    });

    it('fails verification when served bytes do not match the manifest', async () => {
      const approval = await manager.activateSkill('docs', entry.uri);
      const tampered = new Map(fileContents);
      tampered.set(entry.uri, '---\nname: demo\ndescription: demo skill\n---\n\nTAMPERED\n');
      await manager.refreshListing('docs', makeMockClient(tampered, [entry]) as never);

      const result = await manager.activateSkill('docs', entry.uri, approval.manifestHash);
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('verification-failed');
    });

    it('rejects dynamic skills', async () => {
      const dynamic: McpSkillEntry = { uri: 'skill://dyn/SKILL.md', frontmatter: { name: 'dyn', description: 'dyn' }, resources: 'dynamic' };
      await manager.refreshListing('dyn', makeMockClient(new Map(), [dynamic]) as never);

      const result = await manager.activateSkill('dyn', dynamic.uri);
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('unsupported');
    });

    it('returns not-found for unknown skills', async () => {
      const result = await manager.activateSkill('docs', 'skill://unknown/SKILL.md');
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('not-found');
    });
  });

  describe('readSkillFile', () => {
    beforeEach(async () => {
      await manager.refreshListing('docs', client as never);
      const approval = await manager.activateSkill('docs', entry.uri);
      await manager.activateSkill('docs', entry.uri, approval.manifestHash);
    });

    it('reads and verifies supporting files', async () => {
      const result = await manager.readSkillFile('docs', entry.uri, 'refs/guide.md');

      expect(result.ok).toBe(true);
      expect(result.content).toBe('Guide contents');
    });

    it('rejects files that are not in the held manifest', async () => {
      const result = await manager.readSkillFile('docs', entry.uri, 'refs/secret.md');
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('verification-failed');
    });

    it('rejects reads for skills that are not activated', async () => {
      const result = await manager.readSkillFile('docs', 'skill://other/SKILL.md', 'refs/guide.md');
      expect(result.ok).toBe(false);
      expect(result.reason).toBe('not-found');
    });
  });
});
