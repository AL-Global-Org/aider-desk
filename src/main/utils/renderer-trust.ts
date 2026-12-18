import { isAbsolute } from 'node:path';
import { Buffer } from 'node:buffer';
import { pathToFileURL } from 'node:url';

import { is } from '@electron-toolkit/utils';
import { RENDERER_TRUST_ARG_PREFIX, type RendererTrustConfig } from '@common/preload-trust';

export interface RendererTarget {
  url: string;
  trustConfig: RendererTrustConfig;
}

export const resolveRendererTarget = (rendererPath: string): RendererTarget => {
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    const rendererUrl = process.env['ELECTRON_RENDERER_URL'];
    return {
      url: rendererUrl,
      trustConfig: { rendererUrl },
    };
  }
  if (!isAbsolute(rendererPath)) {
    throw new Error(`Renderer path must be absolute: ${rendererPath}`);
  }
  const rendererFileUrl = pathToFileURL(rendererPath).href;
  return {
    url: rendererFileUrl,
    trustConfig: { rendererFileUrl },
  };
};

export const getRendererTrustArgs = (target: RendererTarget): string[] => {
  return [RENDERER_TRUST_ARG_PREFIX + Buffer.from(JSON.stringify(target.trustConfig)).toString('base64url')];
};
