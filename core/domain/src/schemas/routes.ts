import { z } from 'zod';
import { idSchema } from '../ids.js';
import { labelSchema } from '../text.js';
import {
  assumptionsBundleSchema,
  capacityEntrySchema,
  catalogBundleSchema,
  edgeRuleSchema,
  familyDefSchema,
  variantAliasSchema,
  latencyEntrySchema,
  moveDefSchema,
  pricedSnapshotSchema,
  swapRuleSchema,
  tierDefSchema,
  variantDefSchema,
} from './catalog.js';
import {
  derivationSchema,
  issueSchema,
  savedVersionSchema,
  storedRunSchema,
  validResultSchema,
  versionStateSchema,
} from './engine.js';
import { architectureDocSchema, inputOriginsSchema, scenarioSpecSchema } from './graph.js';
import { confirmedRequirementSchema, coverageReportSchema } from './ai.js';
import { knowledgeCardSchema, knowledgeSubsetSchema } from './knowledge.js';
import { personSchema, roleSchema } from './identity.js';

// CONTRACTS §5.3–§5.6 route shapes owned by modules 02 (catalog), 03 (engine runs) and 04 (projects).

// ── §5.3 Catalog ────────────────────────────────────────────────────────────────────────────────

export const palettePriceSchema = z.strictObject({
  variant: z.string(),
  tier: z.string().nullable(),
  basis: z.string(),
  monthlyMicroUsd: z.number().int().nullable(),
  missingPriceIds: z.array(z.string()).optional(),
  sources: z.array(
    z.strictObject({
      priceId: z.string(),
      origin: z.enum(['organiser_chart', 'aws_reference']),
      chartId: z.string().optional(),
      sku: z.string().optional(),
      sourceUrl: z.string(),
      retrievedAt: z.string(),
    }),
  ),
});
export type PalettePrice = z.infer<typeof palettePriceSchema>;

export const catalogVariantSchema = variantDefSchema.extend({
  selectable: z.boolean(),
  unselectableReason: z.string().optional(),
});
export type CatalogVariant = z.infer<typeof catalogVariantSchema>;

export const catalogResponseSchema = z
  .strictObject({
    version: z.string(),
    digest: z.string(),
    families: z.array(familyDefSchema),
    variants: z.array(catalogVariantSchema),
    tiers: z.array(tierDefSchema),
    palettePrices: z.array(palettePriceSchema),
    swapMatrix: z.array(swapRuleSchema),
    edgeRules: z.array(edgeRuleSchema),
    moves: z.array(moveDefSchema),
    variantAliases: z.array(variantAliasSchema),
  })
  .meta({ id: 'CatalogResponse' });
export type CatalogResponse = z.infer<typeof catalogResponseSchema>;

export const capacityResponseSchema = z.strictObject({
  version: z.string(),
  entries: z.array(capacityEntrySchema),
});
export const latencyResponseSchema = z.strictObject({
  version: z.string(),
  entries: z.array(latencyEntrySchema),
});

export const referenceResponseSchema = z
  .strictObject({
    formulas: z.array(
      z.strictObject({
        formulaId: z.string(),
        title: z.string(),
        expression: z.string(),
        section: z.string(),
      }),
    ),
    assumptions: assumptionsBundleSchema.shape.entries,
    capacity: z.array(capacityEntrySchema),
    latency: z.array(latencyEntrySchema),
    pricing: z.strictObject({
      snapshotId: z.string(),
      retrievedAt: z.string(),
      entries: z.number().int(),
    }),
  })
  .meta({ id: 'ReferenceResponse' });

/** CONTRACTS §7 `PreviewBundle`: everything the browser worker needs, versioned as one unit. */
export const previewBundleSchema = z
  .strictObject({
    version: z.string(),
    digest: z.string(),
    bundles: z.strictObject({
      catalog: catalogBundleSchema,
      pricing: pricedSnapshotSchema,
      assumptions: assumptionsBundleSchema,
    }),
    knowledge: knowledgeSubsetSchema,
  })
  .meta({ id: 'PreviewBundle' });
export type PreviewBundle = z.infer<typeof previewBundleSchema>;

// ── §5.4 Projects ───────────────────────────────────────────────────────────────────────────────

export const SAMPLE_IDS = ['I1', 'B3', 'B4', 'B5', 'B6', 'B10-01'] as const;
export const sampleIdSchema = z.enum(SAMPLE_IDS);
export type SampleId = z.infer<typeof sampleIdSchema>;

/** A project name: trimmed and sanitised; empty is E_VALIDATION, over 60 code points E_TEXT_LIMIT. */
export const projectNameSchema = labelSchema.pipe(z.string().min(1, 'Name is required'));

/** `role` is the caller's role in the project's workspace; `createdBy` is who created the project. */
export const projectSummarySchema = z
  .strictObject({
    projectId: idSchema('prj'),
    name: z.string(),
    workspaceId: idSchema('wsp'),
    headVersionId: idSchema('ver').nullable(),
    updatedAt: z.iso.datetime(),
    role: roleSchema,
    createdBy: personSchema.nullable(),
  })
  .meta({ id: 'ProjectSummary' });
export type ProjectSummary = z.infer<typeof projectSummarySchema>;

export const createProjectRequestSchema = z
  .strictObject({ name: projectNameSchema, sample: sampleIdSchema.nullable() })
  .meta({ id: 'CreateProjectRequest' });
export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

export const createProjectResponseSchema = z
  .strictObject({
    project: z.strictObject({
      projectId: idSchema('prj'),
      name: z.string(),
      workspaceId: idSchema('wsp'),
      headVersionId: idSchema('ver'),
      createdAt: z.iso.datetime(),
    }),
    version: savedVersionSchema,
  })
  .meta({ id: 'CreateProjectResponse' });
export type CreateProjectResponse = z.infer<typeof createProjectResponseSchema>;

/** The projects of the session's active workspace, most recently edited first. */
export const listProjectsQuerySchema = z.strictObject({
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const listProjectsResponseSchema = z
  .strictObject({ projects: z.array(projectSummarySchema), next: z.string().nullable() })
  .meta({ id: 'ListProjectsResponse' });
export type ListProjectsResponse = z.infer<typeof listProjectsResponseSchema>;

/** CONTRACTS §9 `graph_versions.origin`; the save route always writes `user`, AI applies the other kinds. */
export const versionOriginSchema = z.enum([
  'user',
  'ai_draft',
  'reference_template',
  'ai_architect',
  'reviewer_fix',
  'import',
]);

export const projectDetailSchema = z
  .strictObject({
    project: projectSummarySchema,
    head: z
      .strictObject({
        versionId: idSchema('ver'),
        state: versionStateSchema,
        runId: idSchema('run').nullable(),
        resultHash: z.string().nullable(),
        origin: versionOriginSchema,
        createdAt: z.iso.datetime(),
      })
      .nullable(),
    /** The confirmed requirement at the project's revision pointer (GD-22). */
    requirement: confirmedRequirementSchema.nullable(),
    /** G4 for the head's run against the current requirement; null without one or when the head is not verified. */
    coverage: coverageReportSchema.nullable(),
  })
  .meta({ id: 'ProjectDetail' });
export type ProjectDetail = z.infer<typeof projectDetailSchema>;

export const renameProjectRequestSchema = z
  .strictObject({ name: projectNameSchema })
  .meta({ id: 'RenameProjectRequest' });

export const renameProjectResponseSchema = z.strictObject({ project: projectSummarySchema });

/** `DELETE /api/projects/:id`: a soft delete; the project disappears from every list and link. */
export const deleteProjectResponseSchema = z
  .strictObject({ projectId: idSchema('prj'), deletedAt: z.iso.datetime() })
  .meta({ id: 'DeleteProjectResponse' });
export type DeleteProjectResponse = z.infer<typeof deleteProjectResponseSchema>;

/** `POST /api/projects/:id/restore`: undoes a delete made within the last hour. */
export const restoreProjectResponseSchema = renameProjectResponseSchema;

// ── §5.5 Versions and head ──────────────────────────────────────────────────────────────────────

/**
 * The browser's preview evaluations since the last acknowledged batch (CONTRACTS §5.5, A§12.4). Stored
 * as `trace_spans` with the version; `seq` counts per `editorSessionId` (one per page load).
 */
export const previewSpansSchema = z
  .strictObject({
    editorSessionId: z.uuid(),
    fromSeq: z.number().int().min(0),
    spans: z
      .array(
        z.strictObject({
          seq: z.number().int().min(0),
          inputHash: z.string().max(128),
          resultHash: z.string().max(128).nullable(),
          durationMs: z.number().min(0).max(600_000),
          startedAt: z.iso.datetime(),
        }),
      )
      .max(200),
    dropped: z.number().int().min(0),
  })
  .meta({ id: 'PreviewSpans' });
export type PreviewSpans = z.infer<typeof previewSpansSchema>;

export const saveVersionRequestSchema = z
  .strictObject({
    parentId: idSchema('ver').nullable(),
    clientRev: z.number().int().min(0),
    doc: architectureDocSchema,
    inputOrigins: inputOriginsSchema,
    changeSummary: z.string().max(200).optional(),
    previewSpans: previewSpansSchema.optional(),
  })
  .meta({ id: 'SaveVersionRequest' });
export type SaveVersionRequest = z.infer<typeof saveVersionRequestSchema>;

export const versionListItemSchema = z.strictObject({
  versionId: idSchema('ver'),
  parentId: idSchema('ver').nullable(),
  origin: versionOriginSchema,
  state: versionStateSchema,
  runId: idSchema('run').nullable(),
  changeSummary: z.string().nullable(),
  jobId: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type VersionListItem = z.infer<typeof versionListItemSchema>;

export const listVersionsResponseSchema = z
  .strictObject({ versions: z.array(versionListItemSchema), next: idSchema('ver').nullable() })
  .meta({ id: 'ListVersionsResponse' });
export type ListVersionsResponse = z.infer<typeof listVersionsResponseSchema>;

export const versionDetailSchema = z
  .strictObject({
    versionId: idSchema('ver'),
    projectId: idSchema('prj'),
    parentId: idSchema('ver').nullable(),
    origin: versionOriginSchema,
    doc: architectureDocSchema,
    docHash: z.string(),
    inputOrigins: inputOriginsSchema,
    requirementRev: z.number().int().nullable(),
    issues: z.array(issueSchema),
    state: versionStateSchema,
    inputHash: z.string().nullable(),
    runId: idSchema('run').nullable(),
    resultHash: z.string().nullable(),
    jobId: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'VersionDetail' });
export type VersionDetail = z.infer<typeof versionDetailSchema>;

export const moveHeadRequestSchema = z
  .strictObject({ versionId: idSchema('ver'), expectedHeadVersionId: idSchema('ver') })
  .meta({ id: 'MoveHeadRequest' });
export const moveHeadResponseSchema = z.strictObject({
  headVersionId: idSchema('ver'),
  requirementRev: z.number().int().nullable(),
});

// ── §3.1 Export and §5.11 Import ────────────────────────────────────────────────────────────────

export const EXPORT_MEDIA_TYPE = 'application/vnd.systemcraft.architecture+json';

/** The portable JSON export (R1.6): the strict document plus an envelope with origins, versions and hashes. */
export const architectureExportSchema = z
  .strictObject({
    mediaType: z.literal(EXPORT_MEDIA_TYPE),
    formatVersion: z.literal('1.0'),
    exportedAt: z.iso.datetime(),
    doc: architectureDocSchema,
    inputOrigins: inputOriginsSchema,
    versions: z.strictObject({
      engine: z.string().min(1).max(64),
      catalog: z.string().min(1).max(64),
      pricingSnapshot: z.string().min(1).max(64),
      assumptions: z.string().min(1).max(64),
      knowledge: z.string().min(1).max(64),
    }),
    digests: z.record(z.string().max(64), z.string().max(128)),
    // The confirmed requirement arrives with module 11; until then exports carry null.
    requirement: z.unknown().nullable(),
    verification: z.strictObject({ inputHash: z.string(), resultHash: z.string() }).nullable(),
  })
  .meta({ id: 'ArchitectureExport' });
export type ArchitectureExport = z.infer<typeof architectureExportSchema>;

export const importRequestSchema = z
  .strictObject({
    /** null creates a new project; a project ID adds the file as a new head version of that project. */
    projectId: idSchema('prj').nullable(),
    name: projectNameSchema,
    file: architectureExportSchema,
  })
  .meta({ id: 'ImportRequest' });
export type ImportRequest = z.infer<typeof importRequestSchema>;

export const importResponseSchema = z
  .strictObject({ projectId: idSchema('prj'), version: savedVersionSchema })
  .meta({ id: 'ImportResponse' });
export type ImportResponse = z.infer<typeof importResponseSchema>;

// ── §5.6 Engine runs ────────────────────────────────────────────────────────────────────────────

export const engineRunRequestSchema = z
  .strictObject({
    projectId: idSchema('prj'),
    versionId: idSchema('ver').optional(),
    doc: architectureDocSchema.optional(),
    scenario: scenarioSpecSchema.optional(),
  })
  .superRefine((body, ctx) => {
    if ((body.versionId === undefined) === (body.doc === undefined)) {
      ctx.addIssue({ code: 'custom', message: 'Send exactly one of versionId or doc', path: [] });
    }
    if (body.versionId !== undefined && body.scenario !== undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'A scenario is accepted only with doc',
        path: ['scenario'],
      });
    }
  })
  .meta({ id: 'EngineRunRequest' });
export type EngineRunRequest = z.infer<typeof engineRunRequestSchema>;

export const engineRunResponseSchema = z
  .strictObject({
    runId: idSchema('run'),
    inputHash: z.string(),
    resultHash: z.string(),
    cached: z.boolean(),
    durationMs: z.number(),
    result: validResultSchema,
  })
  .meta({ id: 'EngineRunResponse' });
export type EngineRunResponse = z.infer<typeof engineRunResponseSchema>;

export const derivationResponseSchema = z
  .strictObject({
    pointer: z.string(),
    derivation: derivationSchema,
    resolvedInputs: z.array(
      z.strictObject({
        name: z.string(),
        value: z.union([z.number(), z.string()]),
        source: z.record(z.string(), z.unknown()).optional(),
      }),
    ),
  })
  .meta({ id: 'DerivationResponse' });

export { storedRunSchema };

// ── §5.3 knowledge cards and §5.9 findings (module 10) ────────────────────────────────────────────

/** `GET /api/knowledge/cards/:id`: an approved card; unknown or not yet reviewed → 404. */
export const knowledgeCardParamsSchema = z.strictObject({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9-]{1,63}$/),
});
export const knowledgeCardResponseSchema = knowledgeCardSchema;

/**
 * `GET /api/findings?projectId=…&versionId=…` or `…&proposalId=…`. Exactly one of the two targets; the route answers
 * `422 E_VALIDATION` for both or neither (module 10 proposal P-2).
 */
export const findingsQuerySchema = z.strictObject({
  projectId: idSchema('prj'),
  versionId: idSchema('ver').optional(),
  proposalId: idSchema('prp').optional(),
  /** With a version: when it has no finished review, the findings of the latest reviewed version before it. */
  earlier: z.enum(['true', 'false']).optional(),
});
export type FindingsQuery = z.infer<typeof findingsQuerySchema>;
