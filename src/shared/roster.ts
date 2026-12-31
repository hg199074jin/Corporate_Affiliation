import { getCaptureSource, sourceLabel } from "./cicpa";
import type { CompanyCapture, DataSource } from "./types";

export type RosterEntityType = "个人" | "机构" | "未知";

export interface PersonRosterRow {
  key: string;
  name: string;
  companyName: string;
  roles: string[];
  ratioText: string;
  entityType: RosterEntityType;
  scopeText: string;
  crossCompany: boolean;
  sourceText: string;
  sourceUrl: string;
  sourceSections: string[];
}

interface RosterBucket {
  name: string;
  companyName: string;
  roles: Set<string>;
  ratios: Set<string>;
  types: Set<RosterEntityType>;
  scopes: Set<"current" | "historical">;
  sourceSections: Set<string>;
  source: string;
  sourceUrl: string;
}

function normalizeName(value: string): string {
  return value.normalize("NFKC").replace(/\s+/g, "").toLowerCase();
}

function validName(value: string | null | undefined): string {
  const name = (value ?? "").replace(/\s+/g, " ").trim();
  return name && !/^(--|-|—|暂无|无|未披露)$/.test(name) ? name : "";
}

function sourceTextForCompany(company: CompanyCapture): string {
  const sources = company.sourceSnapshots
    ? (Object.keys(company.sourceSnapshots) as DataSource[])
    : [getCaptureSource(company)];
  return sources.map((source) => sourceLabel(source)).join(" + ");
}

export function buildPeopleRoster(companies: CompanyCapture[]): PersonRosterRow[] {
  const companyBuckets: RosterBucket[][] = [];
  const nameCompanies = new Map<string, Set<string>>();

  for (const company of companies) {
    const buckets = new Map<string, RosterBucket>();
    const sourceText = sourceTextForCompany(company);
    const add = (
      rawName: string | null | undefined,
      role: string,
      options: {
        ratio?: string | number | null;
        entityType?: RosterEntityType;
        scope?: "current" | "historical";
        section?: string;
      } = {},
    ): void => {
      const name = validName(rawName);
      if (!name) return;
      const key = normalizeName(name);
      const bucket =
        buckets.get(key) ??
        ({
          name,
          companyName: company.companyName,
          roles: new Set<string>(),
          ratios: new Set<string>(),
          types: new Set<RosterEntityType>(),
          scopes: new Set<"current" | "historical">(),
          sourceSections: new Set<string>(),
          source: sourceText,
          sourceUrl: company.sourceUrl,
        } satisfies RosterBucket);
      bucket.roles.add(role);
      if (options.ratio !== null && options.ratio !== undefined && String(options.ratio).trim()) {
        bucket.ratios.add(String(options.ratio).trim());
      }
      bucket.types.add(options.entityType ?? "未知");
      bucket.scopes.add(options.scope ?? "current");
      if (options.section) bucket.sourceSections.add(options.section);
      buckets.set(key, bucket);
      const companiesForName = nameCompanies.get(key) ?? new Set<string>();
      companiesForName.add(company.id);
      nameCompanies.set(key, companiesForName);
    };

    add(company.legalRepresentative, "法定代表人", { entityType: "个人", section: "法定代表人" });
    for (const item of company.shareholderDetails ?? []) {
      add(item.name, "股东", {
        ratio: item.ratioText ?? (item.ratio !== null ? `${item.ratio}%` : null),
        entityType: item.entityType === "natural" ? "个人" : item.entityType === "legal" ? "机构" : "未知",
        section: item.sourceSection || "股东信息",
      });
    }
    const detailedShareholders = new Set(
      (company.shareholderDetails ?? []).map((item) => normalizeName(item.name)),
    );
    for (const name of company.shareholders ?? []) {
      if (!detailedShareholders.has(normalizeName(name))) {
        add(name, "股东", { section: "股东信息" });
      }
    }
    for (const item of company.executives ?? []) {
      add(item.name, item.role ? item.role : "高级职员", { entityType: "个人", section: "主要人员" });
    }
    for (const item of company.actualControllers ?? []) {
      add(item.name, "实际控制人", {
        ratio: item.benefitRatio !== null ? `${item.benefitRatio}%` : null,
        entityType: item.kind && /机构|公司|企业/.test(item.kind) ? "机构" : "个人",
        section: item.sourceSection || "实际控制人",
      });
    }
    for (const item of company.beneficialOwners ?? []) {
      add(item.name, "受益所有人", {
        ratio: item.benefitRatio !== null ? `${item.benefitRatio}%` : null,
        section: item.sourceSection || "受益所有人",
      });
    }
    for (const item of company.beneficialShareholders ?? []) {
      add(item.name, "受益股东", {
        ratio: item.benefitRatio !== null ? `${item.benefitRatio}%` : null,
        section: item.sourceSection || "受益股东",
      });
    }
    for (const partner of company.partners ?? []) {
      add(partner.name, `合伙人（${partner.role}）`, {
        ratio: partner.ratioText,
        section: "合伙人",
      });
    }
    for (const branch of company.branches ?? []) {
      add(branch.manager, `分支机构负责人（${branch.name}）`, {
        entityType: "个人",
        scope: branch.status && /注销|吊销/.test(branch.status) ? "historical" : "current",
        section: "分支机构",
      });
    }
    for (const change of company.personnelChanges ?? []) {
      for (const name of change.joined ?? []) {
        add(name, `历史增补（${change.role}）`, {
          entityType: "个人",
          scope: "historical",
          section: `变更信息 ${change.date}`,
        });
      }
      for (const name of change.left ?? []) {
        add(name, `历史离任（${change.role}）`, {
          entityType: "个人",
          scope: "historical",
          section: `变更信息 ${change.date}`,
        });
      }
    }
    for (const change of company.shareholderChanges ?? []) {
      for (const name of change.joined ?? []) {
        add(name, "历史股东（新增）", {
          scope: "historical",
          section: `股东变更 ${change.date}`,
        });
      }
      for (const name of change.left ?? []) {
        add(name, "历史股东（退出）", {
          scope: "historical",
          section: `股东变更 ${change.date}`,
        });
      }
    }
    companyBuckets.push(Array.from(buckets.values()));
  }

  const rows: PersonRosterRow[] = [];
  for (const buckets of companyBuckets) {
    for (const bucket of buckets) {
      const key = normalizeName(bucket.name);
      const roles = Array.from(bucket.roles);
      const scopeText =
        bucket.scopes.has("current") && bucket.scopes.has("historical")
          ? "当前/历史"
          : bucket.scopes.has("historical")
            ? "历史"
            : "当前";
      const entityType: RosterEntityType = bucket.types.has("个人")
        ? "个人"
        : bucket.types.has("机构")
          ? "机构"
          : "未知";
      rows.push({
        key: `${key}|${bucket.companyName}`,
        name: bucket.name,
        companyName: bucket.companyName,
        roles,
        ratioText: Array.from(bucket.ratios).join("；"),
        entityType,
        scopeText,
        crossCompany: (nameCompanies.get(key)?.size ?? 0) > 1,
        sourceText: bucket.source,
        sourceUrl: bucket.sourceUrl,
        sourceSections: Array.from(bucket.sourceSections),
      });
    }
  }
  return rows.sort((left, right) => {
    const byName = left.name.localeCompare(right.name, "zh-CN");
    return byName !== 0 ? byName : left.companyName.localeCompare(right.companyName, "zh-CN");
  });
}

export function rosterSearchText(row: PersonRosterRow): string {
  return `${row.name} ${row.companyName} ${row.roles.join(" ")} ${row.scopeText} ${row.crossCompany ? "跨企业同名" : ""}`.toLowerCase();
}
