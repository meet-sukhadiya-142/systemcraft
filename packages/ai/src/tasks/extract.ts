import { readFile } from 'node:fs/promises';
import {
  canonicalJson,
  codePointLength,
  DomainId,
  REQUIREMENT_MAX_CODE_POINTS,
  RequirementSpec,
  sha256Hex,
  type ClarificationAnswers,
  type DomainProfile,
  type G0Report,
  type LLMClient,
  type LLMMessage,
  type LLMResult,
  type ParsedSpan,
  type PatternInput,
} from '@systemcraft/domain';
import { crossCheckExtraction, parseQuantities } from '@systemcraft/quality';

// The `extract` task (DEV-3 E3-D1-04, A§10.5 steps A–B): code parses every quantity first, the fast model maps the
// requirement to a domain, capability IDs and parsed input IDs only, and G0 reconciles its answer against the text.

export const EXTRACT_PROMPT_VERSION = 'extract@v1';

export type ExtractionInput = {
  text: string;
  projectId: string;
  /** Job tags, including the server's `fixture:<scenarioId>` in simulated mode. */
  tags: string[];
  /** The capability vocabulary the model may choose from (IDs only). */
  capabilityIds: readonly string[];
  answers: ClarificationAnswers | null;
  profile: DomainProfile | null;
  requiredInputs: PatternInput[];
  /** The server-generated `clr_` ID G0 stamps on a clarification this run may raise (contract 1.1.0). */
  clarificationId: string;
};

export type ExtractionOutcome =
  | { status: 'ok'; spec: RequirementSpec; g0: G0Report; llm: LLMResult<RequirementSpec> }
  /** Rejected before dispatch: nothing was sent to the model. */
  | { status: 'rejected'; code: 'E_TEXT_LIMIT' }
  /** Refused, incomplete, invalid, blocked or error: never parsed, never reconciled. */
  | { status: 'failed'; llm: LLMResult<RequirementSpec> };

export async function loadPrompt(version: string): Promise<string> {
  return readFile(new URL(`../../prompts/${version}.md`, import.meta.url), 'utf8');
}

/** Untrusted text inside a delimited data block: escaping `&`, `<` and `>` means it can never close the block. */
export function asData(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function quantityLine(text: string, span: ParsedSpan): string {
  const quote = asData(text.slice(span.span[0], span.span[1]));
  const percentile = span.percentile === null ? '' : ` | percentile p${span.percentile}`;
  return `${span.inputId} | "${quote}" | unit ${span.unit}${percentile} | candidate fields: ${
    span.candidateFields.join(', ') || 'none'
  }`;
}

export function extractMessages(
  systemPrompt: string,
  text: string,
  capabilityIds: readonly string[],
): LLMMessage[] {
  const spans = parseQuantities(text);
  const user = [
    '<requirement>',
    asData(text),
    '</requirement>',
    '<parsed_quantities>',
    ...spans.map((span) => quantityLine(text, span)),
    '</parsed_quantities>',
    '<capabilities>',
    capabilityIds.join(', '),
    '</capabilities>',
    '<domains>',
    DomainId.options.join(', '),
    '</domains>',
  ].join('\n');
  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: user },
  ];
}

export async function extractRequirement(
  input: ExtractionInput,
  deps: { llm: LLMClient; systemPrompt?: string },
): Promise<ExtractionOutcome> {
  // A§10.10: over-limit text is rejected before any model dispatch, never truncated.
  if (codePointLength(input.text) > REQUIREMENT_MAX_CODE_POINTS) {
    return { status: 'rejected', code: 'E_TEXT_LIMIT' };
  }
  const text = input.text.normalize('NFC');
  const systemPrompt = deps.systemPrompt ?? (await loadPrompt(EXTRACT_PROMPT_VERSION));
  const llm = await deps.llm.call({
    task: 'extract',
    schema: RequirementSpec,
    promptVersion: EXTRACT_PROMPT_VERSION,
    retrievalManifest: null,
    projectId: input.projectId,
    contextHash: sha256Hex(
      canonicalJson({ textHash: sha256Hex(text), capabilityIds: input.capabilityIds }),
    ),
    tags: input.tags,
    messages: extractMessages(systemPrompt, text, input.capabilityIds),
  });
  if (llm.status !== 'ok') return { status: 'failed', llm };
  const g0 = crossCheckExtraction(text, llm.value, {
    answers: input.answers,
    profile: input.profile,
    requiredInputs: input.requiredInputs,
    clarificationId: input.clarificationId,
  });
  return { status: 'ok', spec: llm.value, g0, llm };
}
