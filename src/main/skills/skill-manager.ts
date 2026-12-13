import fs from 'fs/promises';
import path from 'path';

import { v4 as uuidv4 } from 'uuid';
import { loadFront } from 'yaml-front-matter';
import { SKILLS_TOOL_GROUP_NAME, SKILLS_TOOL_ACTIVATE_SKILL, TOOL_GROUP_NAME_SEPARATOR } from '@common/tools';
import { ContextAssistantMessage, ContextMessage, ContextToolMessage, SkillDefinition as Skill, SkillLocation } from '@common/types';

import type { Project } from '@/project';
import type { Task } from '@/task';
import type { McpManager } from '@/agent';

import { AIDER_DESK_BUILTIN_SKILLS_DIR, AIDER_DESK_DIR, AIDER_DESK_HOME_DIR } from '@/constants';
import { ExtensionManager } from '@/extensions/extension-manager';
import logger from '@/logger';

export interface McpSkillActivation {
  ok: boolean;
  message?: string;
  needsApproval?: boolean;
  manifestHash?: string;
  content?: string;
}

const SKILLS_DIR_NAME = 'skills';
const SKILL_MARKDOWN_FILE = 'SKILL.md';

const TOOL_NAME = `${SKILLS_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${SKILLS_TOOL_ACTIVATE_SKILL}`;

const TRUTHY_BOOLEAN_VALUES = new Set(['true', 'yes', 'on', '1']);
const FALSY_BOOLEAN_VALUES = new Set(['false', 'no', 'off', '0']);

const parseBooleanFrontMatterField = (value: unknown, defaultValue: boolean): boolean => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    const normalized = value.toString();
    if (TRUTHY_BOOLEAN_VALUES.has(normalized)) {
      return true;
    }
    if (FALSY_BOOLEAN_VALUES.has(normalized)) {
      return false;
    }
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (TRUTHY_BOOLEAN_VALUES.has(normalized)) {
      return true;
    }
    if (FALSY_BOOLEAN_VALUES.has(normalized)) {
      return false;
    }
  }
  return defaultValue;
};

const parseSkillFrontMatter = (markdown: string): { name: string; description: string; disableModelInvocation: boolean; userInvocable: boolean } | null => {
  const parsed = loadFront(markdown);
  const name = typeof parsed.name === 'string' ? parsed.name : undefined;
  const description = typeof parsed.description === 'string' ? parsed.description : undefined;

  if (!name || !description) {
    return null;
  }

  return {
    name,
    description,
    disableModelInvocation: parseBooleanFrontMatterField(parsed['disable-model-invocation'], false),
    userInvocable: parseBooleanFrontMatterField(parsed['user-invocable'], true),
  };
};

const safeReadDir = async (dirPath: string): Promise<string[]> => {
  try {
    return await fs.readdir(dirPath);
  } catch {
    return [];
  }
};

const safeStat = async (filePath: string): Promise<import('fs').Stats | null> => {
  try {
    return await fs.stat(filePath);
  } catch {
    return null;
  }
};

const loadSkillsFromDir = async (skillsRootDir: string, location: SkillLocation): Promise<Skill[]> => {
  const entries = await safeReadDir(skillsRootDir);

  const skills: Skill[] = [];
  for (const entry of entries) {
    const dirPath = path.join(skillsRootDir, entry);
    const stat = await safeStat(dirPath);
    if (!stat?.isDirectory()) {
      continue;
    }

    const skillMdPath = path.join(dirPath, SKILL_MARKDOWN_FILE);
    const skillMdStat = await safeStat(skillMdPath);
    if (!skillMdStat?.isFile()) {
      continue;
    }

    let markdown: string;
    try {
      markdown = await fs.readFile(skillMdPath, 'utf8');
    } catch {
      continue;
    }

    const parsed = parseSkillFrontMatter(markdown);
    if (!parsed) {
      continue;
    }

    skills.push({
      name: parsed.name,
      description: parsed.description,
      location,
      dirPath,
      disableModelInvocation: parsed.disableModelInvocation,
      userInvocable: parsed.userInvocable,
    });
  }

  return skills;
};

export class SkillManager {
  private extensionManager: ExtensionManager | undefined;
  private mcpManager: McpManager | undefined;
  private project: Project;

  constructor(project: Project, extensionManager?: ExtensionManager, mcpManager?: McpManager) {
    this.project = project;
    this.extensionManager = extensionManager;
    this.mcpManager = mcpManager;
  }

  async loadAllSkills(): Promise<Skill[]> {
    const globalSkillsDir = path.join(AIDER_DESK_HOME_DIR, SKILLS_DIR_NAME);
    const projectSkillsDir = path.join(this.project.baseDir, AIDER_DESK_DIR, SKILLS_DIR_NAME);

    const extensionSkills: Skill[] = this.extensionManager
      ? this.extensionManager.getSkills(this.project, { getTaskDir: () => this.project.baseDir } as Task)
      : [];

    const [globalSkills, projectSkills, builtinSkills] = await Promise.all([
      loadSkillsFromDir(globalSkillsDir, 'global'),
      loadSkillsFromDir(projectSkillsDir, 'project'),
      loadSkillsFromDir(AIDER_DESK_BUILTIN_SKILLS_DIR, 'builtin'),
    ]);

    const localSkills = [...extensionSkills, ...projectSkills, ...globalSkills, ...builtinSkills];
    const mcpSkills = this.loadMcpSkills(localSkills);
    const allSkills = [...localSkills, ...mcpSkills];

    const seen = new Set<string>();
    const deduped: Skill[] = [];
    for (const skill of allSkills) {
      if (!seen.has(skill.name)) {
        seen.add(skill.name);
        deduped.push(skill);
      }
    }

    return deduped;
  }

  private loadMcpSkills(localSkills: Skill[]): Skill[] {
    if (!this.mcpManager) {
      return [];
    }

    const localNames = new Set(localSkills.map((skill) => skill.name));
    const skills: Skill[] = [];

    for (const { serverName, entry } of this.mcpManager.getMcpSkillEntries()) {
      const name = typeof entry.frontmatter.name === 'string' ? entry.frontmatter.name : undefined;
      const description = typeof entry.frontmatter.description === 'string' ? entry.frontmatter.description : undefined;
      if (!name || !description) {
        continue;
      }
      if (localNames.has(name)) {
        logger.warn(`Skipping MCP skill '${name}' from server '${serverName}': a local skill with the same name exists`);
        continue;
      }
      localNames.add(name);

      skills.push({
        name,
        description,
        location: 'mcp',
        mcpServer: serverName,
        uri: entry.uri,
        disableModelInvocation: parseBooleanFrontMatterField(entry.frontmatter['disable-model-invocation'], false),
        userInvocable: parseBooleanFrontMatterField(entry.frontmatter['user-invocable'], true),
      });
    }

    return skills;
  }

  async getSkills(contextMessages?: ContextMessage[]): Promise<Skill[]> {
    const skills = await this.loadAllSkills();
    const activatedSkillNames = contextMessages ? this.getActivatedSkillNames(contextMessages) : new Set<string>();

    return skills.map((skill) => ({
      ...skill,
      activated: activatedSkillNames.has(skill.name),
    }));
  }

  async getEnabledSkills(): Promise<Skill[]> {
    const disabledSkills = this.project.getProjectSettings().disabledSkills ?? [];
    const skills = await this.loadAllSkills();

    return skills.filter((skill) => !disabledSkills.includes(skill.name));
  }

  async getSkillContent(skillName: string): Promise<string | null> {
    const skills = await this.loadAllSkills();
    const skill = skills.find((s) => s.name === skillName);

    if (!skill) {
      return null;
    }

    if (skill.location === 'mcp' && skill.mcpServer && skill.uri) {
      const activation = await this.activateMcpSkill(skill, undefined);
      return activation.ok ? (activation.content ?? null) : null;
    }

    if (skill.content) {
      return skill.content;
    }

    if (skill.dirPath) {
      const skillMdPath = path.join(skill.dirPath, SKILL_MARKDOWN_FILE);
      try {
        return await fs.readFile(skillMdPath, 'utf8');
      } catch {
        return null;
      }
    }

    return null;
  }

  private async activateMcpSkill(skill: Skill, approvedManifestHash: string | undefined): Promise<McpSkillActivation> {
    if (!this.mcpManager || !skill.mcpServer || !skill.uri) {
      return { ok: false, message: `MCP skill '${skill.name}' has no originating server.` };
    }

    const result = await this.mcpManager.activateMcpSkill(skill.mcpServer, skill.uri, approvedManifestHash);
    if (result.ok) {
      return { ok: true, content: result.content, manifestHash: result.manifestHash };
    }
    if (result.reason === 'needs-approval') {
      return { ok: false, needsApproval: true, manifestHash: result.manifestHash };
    }
    return { ok: false, message: result.message ?? 'Failed to activate MCP skill.' };
  }

  async prepareMcpSkill(skillName: string): Promise<McpSkillActivation> {
    const skills = await this.loadAllSkills();
    const skill = skills.find((s) => s.name === skillName);
    if (!skill || skill.location !== 'mcp') {
      return { ok: false, message: `Skill '${skillName}' is not an MCP-served skill.` };
    }
    return this.activateMcpSkill(skill, undefined);
  }

  async loadMcpSkill(skillName: string, approvedManifestHash: string): Promise<McpSkillActivation> {
    const skills = await this.loadAllSkills();
    const skill = skills.find((s) => s.name === skillName);
    if (!skill || skill.location !== 'mcp') {
      return { ok: false, message: `Skill '${skillName}' is not an MCP-served skill.` };
    }
    return this.activateMcpSkill(skill, approvedManifestHash);
  }

  async readMcpSkillFile(skillName: string, relativePath: string): Promise<McpSkillActivation> {
    const skills = await this.loadAllSkills();
    const skill = skills.find((s) => s.name === skillName);
    if (!skill || skill.location !== 'mcp' || !skill.mcpServer || !skill.uri) {
      return { ok: false, message: `Skill '${skillName}' is not an MCP-served skill. Supporting files can only be read from MCP-served skills.` };
    }
    const result = await this.mcpManager!.readMcpSkillFile(skill.mcpServer, skill.uri, relativePath);
    if (result.ok) {
      return { ok: true, content: result.content };
    }
    return { ok: false, message: result.message ?? 'Failed to read skill file.' };
  }

  getActivatedSkillNames(contextMessages: ContextMessage[]): Set<string> {
    const activatedNames = new Set<string>();

    for (const message of contextMessages) {
      if (message.role === 'assistant' && Array.isArray(message.content)) {
        for (const part of message.content) {
          if (part.type === 'tool-call' && part.toolName === TOOL_NAME && (part.input as Record<string, string>)?.skill) {
            activatedNames.add((part.input as Record<string, string>).skill);
          }
        }
      }
    }

    return activatedNames;
  }

  buildActivateSkillMessages(skillName: string, content: string): [ContextAssistantMessage, ContextToolMessage] {
    const toolCallId = uuidv4();

    const assistantMessage: ContextAssistantMessage = {
      id: uuidv4(),
      role: 'assistant',
      content: [
        {
          type: 'text',
          text: 'User requested the skill activation.',
        },
        {
          type: 'tool-call',
          toolCallId,
          toolName: TOOL_NAME,
          input: { skill: skillName },
        },
      ],
    };

    const toolMessage: ContextToolMessage = {
      id: uuidv4(),
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId,
          toolName: TOOL_NAME,
          output: { type: 'text', value: content },
        },
      ],
    };

    return [assistantMessage, toolMessage];
  }
}
