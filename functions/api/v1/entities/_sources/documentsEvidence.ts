/**
 * Source Module 6 — Uploaded Operational Documents (SOF / NOR / Disbursement Account)
 *
 * Extracts shipping agent names and port call links strictly when the document owner has
 * explicitly granted `consentToShareEvidence: true`. Produces `'document'` evidence linked
 * to the port call reference.
 */

import {
  normalizeEntityKey,
  type PortCallProof,
  type PortEntityRecord,
} from '../../../../../src/domain/entities/evidenceChain';

export interface UploadedMaritimeDocument {
  documentId: string;
  documentType: 'SOF' | 'NOR' | 'DA';
  unlocode: string;
  countryIso2: string;
  vesselName: string;
  imo?: string | null;
  callDateUtc: string;
  rawText?: string;
  declaredAgentName?: string | null;
  consentToShareEvidence: boolean;
}

const AGENT_LINE_RE =
  /(?:ship(?:'s)?\s+agent|port\s+agent|agency|agents?\s+at\s+port|acente|ag[eê]ncia|consignataire)\s*[:\-]\s*([^\r\n;]{3,90})/i;

export function extractAgentNameFromDocument(doc: UploadedMaritimeDocument): string | null {
  if (doc.declaredAgentName?.trim()) return doc.declaredAgentName.trim();
  if (!doc.rawText) return null;
  const m = AGENT_LINE_RE.exec(doc.rawText);
  return m?.[1]?.trim() || null;
}

export function extractDocumentEvidence(
  docs: readonly UploadedMaritimeDocument[]
): { entities: PortEntityRecord[]; callProofs: PortCallProof[] } {
  const entities: PortEntityRecord[] = [];
  const callProofs: PortCallProof[] = [];

  for (const doc of docs) {
    // Explicit owner consent gate — never index or share document evidence without consent
    if (!doc.consentToShareEvidence) continue;
    const agentName = extractAgentNameFromDocument(doc);
    if (!agentName) continue;
    const key = normalizeEntityKey(agentName);
    if (!key) continue;
    const unlocode = doc.unlocode.trim().toUpperCase();
    const country = doc.countryIso2.trim().toUpperCase();
    const entityId = `doc:${unlocode}:agent:${key}`;

    entities.push({
      id: entityId,
      kind: 'agent',
      name: agentName,
      country,
      unlocode,
      website: null,
      lei: null,
      registry_ids: {},
      claimed_by_company_id: null,
      evidence: [
        {
          id: `ev:doc:${doc.documentId}:${key}`,
          entity_id: entityId,
          kind: 'document',
          source_url: `caelus://documents/${encodeURIComponent(doc.documentId)}`,
          observed_utc: doc.callDateUtc,
          detail: {
            document_type: doc.documentType,
            document_id: doc.documentId,
            unlocode,
            vessel_name: doc.vesselName,
            imo: doc.imo ?? null,
            owner_consented: true,
          },
        },
      ],
    });

    callProofs.push({
      unlocode,
      agentEntityId: entityId,
      agentName,
      portCallRef: `${doc.documentType}:${doc.documentId}:${doc.vesselName}`,
      evidenceKind: 'document',
    });
  }

  return { entities, callProofs };
}
