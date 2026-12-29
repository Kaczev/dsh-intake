import Schema from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { registerIntake } from './tools.js';
import { DEFAULT_API_BASE } from './connection.js';

export const name = 'dsh-intake';
export const inject = ['tools', 'agents', 'fs', 'workingDirectory', 'sandboxPolicy', 'credentials', 'systemPrompt'];
export const Config = Schema.object({
  setup: Schema.string().default('').volatile().description('Intake service profiles and default routes (JSON, without credentials).'),
  audioEnabled: Schema.boolean().default(true).volatile().description('Offer the audio transcription tool.'),
  documentEnabled: Schema.boolean().default(true).volatile().description('Offer the document reading tool.'),
  audioApiBaseUrl: Schema.string().default('').volatile().description('Audio transcription API base URL. Empty inherits the previous shared address.'),
  documentApiBaseUrl: Schema.string().default('').volatile().description('Document reading API base URL. Empty inherits the previous shared address.'),
  apiBaseUrl: Schema.string().default(DEFAULT_API_BASE).volatile().description('Legacy shared API base URL, used when an individual address is unset.'),
});

export function apply(ctx, config) {
  return registerIntake(ctx, config, defineTool);
}
