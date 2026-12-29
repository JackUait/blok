import type { AgentActor, AgentSession, CommandLogEntry, DocumentView, ViewArgs } from '../../../../types/agent';
import type { AgentContract, ManifestOverrides } from '../../../../types/tool-manifest';
import type { HostService } from '../../../../types/tools/tool-description';
import { agentAttribution } from '../../../shared/agent/attribution';
import { COMMANDS } from '../../../shared/agent/commands';
import { plannerContextFrom } from '../../../shared/agent/context';
import { describeContract } from '../../../shared/agent/describe';
import { buildDocumentView } from '../../../shared/agent/document-view';
import { FORMS_HOST_SERVICE } from '../../../shared/agent/approval';
import { checkEnvelope } from '../../../shared/agent/envelope';
import { runBatch } from '../../../shared/agent/executor';
import { canPreviewRestore, canRestore } from '../../../shared/agent/version-history';
import { fixedValidator } from '../../../shared/schema/validate';
import type { ToolRuntimeRegistry } from '../../../shared/tool-actions/runtime';
import { buildAgentContract, buildToolManifest } from '../../../shared/tool-manifest';
import type { BlokModules } from '../../../types-internal/blok-modules';
import { runtimesFromTools, snapshotFromTools } from '../../tools/registry-snapshot';
import { getBlokVersion } from '../../utils/version';
import { EditorApplier } from './editor-applier';
import { createEditorPorts } from './editor-ports';
import { nextEditorSessionId } from './session-id';

export type InternalEditorHandle = BlokModules;

export interface ContractSource {
  contract(): AgentContract;
  runtimes(contract: AgentContract): ToolRuntimeRegistry;
}

/** The Share panel's host: the database tool's config.forms. Without it the agent gets no more than the panel offers. */
const withFormsHost = (editor: BlokModules, services: Partial<Record<HostService, unknown>>): Partial<Record<string, unknown>> => {
  const settings: unknown = editor.Tools.blockTools.get('database')?.settings;
  const host = typeof settings === 'object' && settings !== null && 'forms' in settings && settings.forms !== undefined;

  return host ? { ...services, [FORMS_HOST_SERVICE]: true } : services;
};

export const liveContractSource = (
  Blok: BlokModules,
  options: { services?: HostService[]; overrides?: ManifestOverrides; restores?: boolean; previews?: boolean } = {}
): ContractSource => {
  const services = options.services ?? [];
  const snapshot = () => snapshotFromTools(Blok.Tools, {
    blokVersion: getBlokVersion(),
    readOnly: Blok.ReadOnly.isEnabled,
    defaultBlock: Blok.Tools.defaultTool.name,
    services,
    i18n: Blok.I18n,
  });

  return {
    contract: () => buildAgentContract(buildToolManifest(snapshot(), options.overrides), COMMANDS, {
      runtime: 'editor', services, ...(options.restores === true && { restores: true }),
      // The host's own history, not the sync server: it previews only with its own previewRestore.
      previews: options.previews === true,
    }),
    runtimes: () => runtimesFromTools(Blok.Tools),
  };
};

export const createEditorAgentSession = (
  editor: InternalEditorHandle,
  actor: AgentActor,
  options: {
    contractSource?: ContractSource;
    /** Given by a turn begun before this code loaded, which already showed it. */
    id?: string;
    turnId?: string;
    mergeSteps?: 'batch' | 'turn';
    attributeLastEditedBy?: boolean;
    services?: Partial<Record<HostService, unknown>>;
    onPrepared?(type: string, data: Record<string, unknown>): void;
    onPagePointed?(pageId: string): void;
  } = {}
): AgentSession & { sealSteps(): void } => {
  const id = options.id ?? nextEditorSessionId();
  const services: Partial<Record<HostService, unknown>> = options.services ?? {};
  const serviceNames = Object.keys(services).filter((name): name is HostService =>
    (name === 'uploader' || name === 'linkMetadata' || name === 'pageBackend' || name === 'host' || name === 'versionHistory')
    && services[name] !== undefined
  );
  const source = options.contractSource ?? liveContractSource(editor, {
    services: serviceNames, restores: canRestore(services.versionHistory), previews: canPreviewRestore(services.versionHistory),
  });
  const ports = createEditorPorts(editor);
  const applier = new EditorApplier(editor, {
    actor, sessionId: id, turnId: options.turnId ?? id, attributeLastEditedBy: options.attributeLastEditedBy,
    mergeSteps: options.mergeSteps ?? 'batch',
    onPrepared: options.onPrepared,
    onPagePointed: options.onPagePointed,
  });
  const log: CommandLogEntry[] = [];
  const state: {
    cached: { revision: string; runtimes: ToolRuntimeRegistry } | null;
    batchNo: number;
  } = { cached: null, batchNo: 0 };

  const context = () => {
    const contract = source.contract();

    if (state.cached === null || state.cached.revision !== contract.revision) {
      state.cached = { revision: contract.revision, runtimes: source.runtimes(contract) };
    }

    return plannerContextFrom(contract, state.cached.runtimes, ports, fixedValidator(), withFormsHost(editor, services));
  };

  return {
    id,
    actor,
    read: async (args: ViewArgs = {}): Promise<DocumentView> => {
      const ctx = context();

      checkEnvelope({ commands: [{ name: 'doc.read', args: { ...args } }] }, ctx.commands, ctx.validate);
      await applier.settle();

      const view = buildDocumentView(applier.snapshot(), args, ctx, applier.revision(), agentAttribution(actor).by);

      applier.forgetSnapshot();

      return view;
    },
    describe: query => describeContract(source.contract(), query),
    execute: (batch, { signal, approve } = {}) => runBatch({
      batch, ctx: context(), applier, actor, signal, log, batchNo: ++state.batchNo,
      ...(approve !== undefined && { approve: (request) => {
        applier.forgetSnapshot();

        return approve(request);
      } }),
    }).finally(() => applier.forgetSnapshot()),
    log: () => [...log],
    // mergeSteps 'turn': join this turn's batch steps into one native step now.
    sealSteps: () => applier.seal(),
    close: () => applier.dispose(),
  };
};
