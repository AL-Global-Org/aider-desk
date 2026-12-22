import { type AgentProfile, AutonomyMode, ToolApprovalState } from '@common/types';
import {
  MEMORY_TOOL_GROUP_NAME,
  MEMORY_TOOL_RETRIEVE,
  MEMORY_TOOL_STORE,
  TODO_TOOL_GET_ITEMS,
  TODO_TOOL_GROUP_NAME,
  TOOL_GROUP_NAME_SEPARATOR,
} from '@common/tools';

import type { ModelMessage, UserModelMessage } from 'ai';
import type { Task } from '@/task';
import type { ExtensionManager } from '@/extensions';

export const addImportantReminders = async (
  task: Task,
  profile: AgentProfile,
  userRequestMessageIndex: number,
  messages: ModelMessage[],
  extensionManager?: ExtensionManager,
  memoryEnabled: boolean = true,
): Promise<ModelMessage[]> => {
  if (userRequestMessageIndex === -1) {
    return messages;
  }

  const userRequestMessage = messages[userRequestMessageIndex];
  if (!userRequestMessage || userRequestMessage.role !== 'user') {
    return messages;
  }
  const reminders: string[] = [];

  if (profile.useTodoTools) {
    reminders.push(
      `Use the todo tools to track multi-step tasks; on a new prompt, check with ${TODO_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${TODO_TOOL_GET_ITEMS} to resume or clear.`,
    );
  }

  const shouldPresentPlan = task.task.autonomyMode !== AutonomyMode.Autonomous;
  if (shouldPresentPlan && !profile.isSubagent) {
    reminders.push('Before making non-trivial changes, present a concise plan and wait for my approval.');
  }

  if (task.getTaskDir() !== task.getProjectDir()) {
    reminders.push(`You are working in worktree mode inside ${task.getTaskDir()}. Modify files inside that directory when making changes.`);
  }

  if (memoryEnabled && profile.useMemoryTools) {
    const retrieveMemoryAllowed =
      profile.toolApprovals[`${MEMORY_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${MEMORY_TOOL_RETRIEVE}`] !== ToolApprovalState.Never;
    const storeMemoryAllowed = profile.toolApprovals[`${MEMORY_TOOL_GROUP_NAME}${TOOL_GROUP_NAME_SEPARATOR}${MEMORY_TOOL_STORE}`] !== ToolApprovalState.Never;
    if (retrieveMemoryAllowed && storeMemoryAllowed) {
      reminders.push(
        'Retrieve relevant memories before non-trivial work, and silently store only durable, reusable preferences, decisions, or patterns afterward.',
      );
    } else if (retrieveMemoryAllowed) {
      reminders.push('Retrieve relevant memories before non-trivial work when prior context may apply.');
    } else if (storeMemoryAllowed) {
      reminders.push('After completing work, silently store only durable, reusable preferences, decisions, or patterns.');
    }
  }

  let remindersContent = reminders.map((reminder) => `<Reminder>\n${reminder}\n</Reminder>`).join('\n ');
  // Dispatch event to extensions to allow modification of reminders
  if (extensionManager) {
    const extensionResult = await extensionManager.dispatchEvent(
      'onImportantReminders',
      {
        profile,
        agentProfile: profile,
        remindersContent,
      },
      task.project,
      task,
    );
    remindersContent = extensionResult.remindersContent ?? remindersContent;
  }

  if (!remindersContent.trim()) {
    return messages;
  }

  remindersContent = `\n\n<ThisIsImportant>\n${remindersContent}\n</ThisIsImportant>`;

  const updatedFirstUserMessage: UserModelMessage =
    typeof userRequestMessage.content === 'string'
      ? {
          ...userRequestMessage,
          content: `${userRequestMessage.content}${remindersContent}`,
        }
      : {
          ...userRequestMessage,
          content: [...userRequestMessage.content, { type: 'text' as const, text: remindersContent }],
        };

  const newMessages = [...messages];
  newMessages[userRequestMessageIndex] = updatedFirstUserMessage;

  return newMessages;
};
