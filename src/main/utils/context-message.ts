import type { ContextMessage } from '@common/types';

export const stripProviderOptions = <T extends { providerOptions?: unknown }>(value: T): T => {
  if (!('providerOptions' in value)) {
    return value;
  }
  const copy = { ...value };
  delete copy.providerOptions;
  return copy;
};

export const stripContentProviderOptions = (content: ContextMessage['content']) => (typeof content === 'string' ? content : content.map(stripProviderOptions));
