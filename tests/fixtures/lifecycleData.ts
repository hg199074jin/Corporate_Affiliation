import type { CompanyCapture } from "../../src/shared/types";
import { unrelatedCompany } from "./companyData";

const capturedAt = Date.parse("2026-12-30T12:00:00Z");

export const cancelledPredecessor: CompanyCapture = {
  ...unrelatedCompany,
  id: "lifecycle-predecessor",
  companyName: "已注销前序公司",
  shortName: "前序公司",
  status: "注销",
  statusAttention: { kind: "cancellation", date: "2019-10-15", label: "注销", rawText: "注销 2019-10-15" },
  establishmentDate: "2012-01-01",
  legalRepresentative: "甲某",
  phones: ["13800008888"],
  email: "predecessor@example.cn",
  emails: ["predecessor@example.cn"],
  address: "河南省甲市甲区前序路1号",
  shareholders: [],
  executives: [{ name: "乙某", role: "经理" }],
  actualControllers: [],
  beneficialOwners: [
    {
      name: "甲某",
      benefitType: "直接或间接股东",
      benefitRatio: 60,
      roleType: "法定代表人",
      identification: "持股25%以上",
      sourceSection: "受益所有人",
    },
  ],
  capturedAt,
};

export const successorCompany: CompanyCapture = {
  ...unrelatedCompany,
  id: "lifecycle-successor",
  companyName: "后续新设公司",
  shortName: "新设公司",
  status: "在营",
  statusAttention: null,
  establishmentDate: "2020-03-10",
  legalRepresentative: "甲某",
  phones: ["13800008888"],
  email: "successor@example.cn",
  emails: ["successor@example.cn"],
  address: "河南省乙市乙区新设路2号",
  shareholders: [],
  executives: [{ name: "丙某", role: "执行董事" }],
  actualControllers: [],
  beneficialOwners: [
    {
      name: "甲某",
      benefitType: "直接或间接股东",
      benefitRatio: 60,
      roleType: "法定代表人",
      identification: "持股25%以上",
      sourceSection: "受益所有人",
    },
  ],
  capturedAt,
};
