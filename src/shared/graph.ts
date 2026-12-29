import type { ComparisonResult, EvidenceItem } from "./types";

export interface GraphNode {
  id: string;
  label: string;
  type: "company" | "person" | "contact" | "address" | "thirdParty";
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  strength: string;
  kind: string;
  description: string;
  evidenceId: string;
}

export interface RelationGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const PERSON_KINDS = new Set([
  "legalRepresentative",
  "samePersonName",
  "historicalOverlap",
  "historicalOverlapPossible",
  "historicalSequential",
  "commonController",
  "commonBeneficialOwner",
]);
const CONTACT_KINDS = new Set(["exactPhone", "phoneTail", "exactEmail", "emailDomain"]);
const ADDRESS_KINDS = new Set(["addressSimilarity", "addressExact", "addressHierarchy", "historicalAddress"]);

export function buildRelationGraph(result: ComparisonResult): RelationGraph {
  const nodes = new Map<string, GraphNode>();
  const edges = new Map<string, GraphEdge>();
  for (const company of result.companies) {
    const id = `company:${company.id}`;
    nodes.set(id, { id, label: company.companyName, type: "company" });
  }

  for (const evidence of result.evidence) {
    if (evidence.reviewStatus === "excluded") {
      continue;
    }
    const companyNodeIds = evidence.companyIds.map((id) => `company:${id}`);
    if (companyNodeIds.length < 2) {
      continue;
    }
    if (PERSON_KINDS.has(evidence.kind)) {
      const personId = `person:${evidence.normalizedValues[0] || evidence.matchedValue}`;
      if (!nodes.has(personId)) {
        nodes.set(personId, { id: personId, label: `${evidence.matchedValue}（姓名一致线索）`, type: "person" });
      }
      for (const companyId of companyNodeIds) {
        addEdge(edges, `${evidence.id}:${companyId}`, companyId, personId, evidence);
      }
    } else if (CONTACT_KINDS.has(evidence.kind)) {
      const contactId = `contact:${evidence.matchedValue}`;
      if (!nodes.has(contactId)) {
        nodes.set(contactId, { id: contactId, label: `${evidence.fieldLabel}：${evidence.matchedValue}`, type: "contact" });
      }
      for (const companyId of companyNodeIds) {
        addEdge(edges, `${evidence.id}:${companyId}`, companyId, contactId, evidence);
      }
    } else if (ADDRESS_KINDS.has(evidence.kind)) {
      const addressId = `address:${evidence.matchedValue}`;
      if (!nodes.has(addressId)) {
        nodes.set(addressId, { id: addressId, label: `${evidence.fieldLabel}：${evidence.matchedValue}`, type: "address" });
      }
      for (const companyId of companyNodeIds) {
        addEdge(edges, `${evidence.id}:${companyId}`, companyId, addressId, evidence);
      }
    } else {
      addEdge(edges, evidence.id, companyNodeIds[0], companyNodeIds[1], evidence);
    }
  }

  return { nodes: Array.from(nodes.values()), edges: Array.from(edges.values()) };
}

function addEdge(
  edges: Map<string, GraphEdge>,
  id: string,
  source: string,
  target: string,
  evidence: EvidenceItem,
): void {
  if (!edges.has(id)) {
    edges.set(id, {
      id,
      source,
      target,
      label: evidence.fieldLabel,
      strength: evidence.strength,
      kind: evidence.kind,
      description: evidence.description,
      evidenceId: evidence.id,
    });
  }
}
