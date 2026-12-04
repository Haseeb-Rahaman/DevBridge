import {
  ContextPackageOptions,
  ContextPackageResult,
  ProjectContextBundle,
  buildContextPackage,
  neutralizeUntrustedText,
} from '../domain/contextPackage';
import { Conversation, Message, PLATFORM_LABELS } from '../domain/conversation';

export type IdeTargetClient = 'antigravity' | 'claude_code' | 'codex' | 'generic_markdown';

export interface IdeMarkdownExport {
  filename: string;
  suggestedWorkspacePath: string;
  placementNote: string;
  packageResult: ContextPackageResult;
  markdown: string;
  charCount: number;
  byteCount: number;
}

export function slugifyProjectName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'devbridge-project';
}

const IDE_TARGET_METADATA: Record<
  IdeTargetClient,
  {
    filename: (slug: string) => string;
    workspacePath: (slug: string) => string;
    placementNote: string;
  }
> = {
  antigravity: {
    filename: (slug) => `devbridge-${slug}-project-context.md`,
    workspacePath: () => '.agents/rules/project-context.md',
    placementNote:
      'Place inside `.agents/rules/project-context.md` (avoids colliding with repository root `AGENTS.md`). Note: exact Antigravity auto-discovery & size limits remain unverified in VT-05; verify in a fresh session.',
  },
  claude_code: {
    filename: (slug) => `devbridge-${slug}-claude-context.md`,
    workspacePath: () => 'docs/devbridge-context.md (referenced from CLAUDE.md)',
    placementNote:
      'Place in your repository (e.g. `docs/devbridge-context.md`) and reference `@docs/devbridge-context.md` from `CLAUDE.md`.',
  },
  codex: {
    filename: (slug) => `devbridge-${slug}-agents-context.md`,
    workspacePath: () => 'docs/devbridge-context.md (referenced from AGENTS.md)',
    placementNote:
      'Place in your repository or summarize approved rules under a dedicated section in `AGENTS.md`.',
  },
  generic_markdown: {
    filename: (slug) => `devbridge-${slug}-context.md`,
    workspacePath: (slug) => `devbridge-${slug}-context.md`,
    placementNote:
      'Standalone Markdown package usable with any IDE assistant, editor chat, or manual archive without MCP.',
  },
};

/**
 * Generates an IDE-ready Markdown file package that works cleanly as a permanent
 * zero-daemon, non-MCP fallback.
 */
export function buildIdeMarkdownExport(
  bundle: ProjectContextBundle,
  target: IdeTargetClient = 'antigravity',
  packageOptions: Partial<Omit<ContextPackageOptions, 'destination'>> = {},
): IdeMarkdownExport {
  const slug = slugifyProjectName(bundle.project.name);
  const meta = IDE_TARGET_METADATA[target];
  const result = buildContextPackage(bundle, {
    outputMode: packageOptions.outputMode ?? 'full_history_plus_context',
    destination: 'ide_markdown',
    selectedConversationIds: packageOptions.selectedConversationIds,
    selectedPlatforms: packageOptions.selectedPlatforms,
    dateFrom: packageOptions.dateFrom,
    dateTo: packageOptions.dateTo,
    selectedApprovedDecisionIds: packageOptions.selectedApprovedDecisionIds,
    selectedOpenQuestionIds: packageOptions.selectedOpenQuestionIds,
    selectedExcerptMessageIds: packageOptions.selectedExcerptMessageIds,
    includeIntelligentSummary: packageOptions.includeIntelligentSummary ?? true,
    includeGoalsAndConstraints: packageOptions.includeGoalsAndConstraints ?? true,
    includeRelevantFiles: packageOptions.includeRelevantFiles ?? true,
    includeProgress: packageOptions.includeProgress ?? true,
    generatedAt: packageOptions.generatedAt,
  });

  const headerNote = [
    `<!-- DevBridge IDE Export | Target: ${target} | Suggested path: ${meta.workspacePath(slug)} -->`,
    `> **Workspace placement:** ${meta.placementNote}`,
    '',
  ].join('\n');

  const markdown = `${headerNote}${result.text}`;
  const charCount = markdown.length;
  const byteCount = new TextEncoder().encode(markdown).length;

  return {
    filename: meta.filename(slug),
    suggestedWorkspacePath: meta.workspacePath(slug),
    placementNote: meta.placementNote,
    packageResult: result,
    markdown,
    charCount,
    byteCount,
  };
}

/**
 * Generates a clean single-conversation Markdown export with Table of Contents & numbered turns.
 */
export function buildSingleConversationMarkdownExport(
  conversation: Conversation,
  messages: readonly Message[],
): { filename: string; markdown: string } {
  const slug = slugifyProjectName(conversation.title);
  const lines: string[] = [
    `# ${conversation.title} (${PLATFORM_LABELS[conversation.platform]})`,
    `Captured (UTC): ${conversation.updatedAt}`,
  ];
  if (conversation.sourceUrl) {
    lines.push(`Source URL: ${conversation.sourceUrl}`);
  }
  lines.push('', '## Table of Contents');
  messages.forEach((msg, index) => {
    const snippet = msg.text.replace(/\s+/g, ' ').slice(0, 60);
    lines.push(`- [Turn ${index + 1} (${msg.role.toUpperCase()})](#turn-${index + 1}): ${snippet}${msg.text.length > 60 ? '...' : ''}`);
  });
  lines.push('');

  messages.forEach((msg, index) => {
    lines.push(`### Turn ${index + 1} (${msg.role.toUpperCase()}) {#turn-${index + 1}}`);
    lines.push(`<devbridge-untrusted>`);
    lines.push(neutralizeUntrustedText(msg.text));
    lines.push('</devbridge-untrusted>');
    lines.push('');
  });

  return {
    filename: `devbridge-${slug}.md`,
    markdown: lines.join('\n'),
  };
}

/**
 * Generates a portable structured JSON export of a single captured conversation.
 */
export function buildSingleConversationJsonExport(
  conversation: Conversation,
  messages: readonly Message[],
): { filename: string; json: string } {
  const slug = slugifyProjectName(conversation.title);
  return {
    filename: `devbridge-${slug}.json`,
    json: JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        conversation,
        messages,
      },
      null,
      2,
    ),
  };
}
