import type { CompanyCapture } from "../../src/shared/types";
import { unrelatedCompany } from "./companyData";

export const companyAWithHistoricalCfo: CompanyCapture = {
  ...unrelatedCompany,
  id: "company-historical-a",
  companyName: "甲历史供应有限公司",
  shortName: "甲历史",
  establishmentDate: "2018-01-01",
  legalRepresentative: "乙",
  address: "河南省甲市甲区甲路1号",
  phones: ["13800001001"],
  email: "a@hist-a.cn",
  emails: ["a@hist-a.cn"],
  shareholders: ["乙"],
  personnelChanges: [
    {
      date: "2020-01-01",
      item: "财务负责人",
      role: "财务负责人",
      before: "",
      after: "甲 [新增]",
      joined: ["甲"],
      left: [],
    },
    {
      date: "2024-06-10",
      item: "财务负责人",
      role: "财务负责人",
      before: "甲 [退出]",
      after: "乙 [新增]",
      joined: ["乙"],
      left: ["甲"],
    },
  ],
  executives: [{ name: "乙", role: "财务负责人" }],
  sourceUrl: "https://www.riskbird.com/ent/hist-a.html?entid=histA",
  capturedAt: 1762156800000,
  missingFields: [],
  warnings: [],
};

export const companyBWithCurrentSupervisor: CompanyCapture = {
  ...unrelatedCompany,
  id: "company-historical-b",
  companyName: "乙历史商贸有限公司",
  shortName: "乙历史",
  establishmentDate: "2019-01-01",
  legalRepresentative: "丙",
  address: "河南省乙市乙区乙路2号",
  phones: ["13800001002"],
  email: "b@hist-b.cn",
  emails: ["b@hist-b.cn"],
  shareholders: ["丙"],
  personnelChanges: [
    {
      date: "2021-05-01",
      item: "主要人员变更",
      role: "主要人员",
      before: "",
      after: "甲 [新增]",
      joined: ["甲"],
      left: [],
    },
  ],
  executives: [
    { name: "丙", role: "执行董事" },
    { name: "甲", role: "监事" },
  ],
  sourceUrl: "https://www.riskbird.com/ent/hist-b.html?entid=histB",
  capturedAt: 1762156860000,
  missingFields: [],
  warnings: [],
};

/** B 公司现任监事甲的起始日期未在变更信息中公示。 */
export const companyBWithUnknownSupervisorStart: CompanyCapture = {
  ...companyBWithCurrentSupervisor,
  personnelChanges: [],
};

/** B 公司甲的监事起始日期晚于 A 公司甲的财务负责人离任日期，不重叠。 */
export const companyBWithLateSupervisor: CompanyCapture = {
  ...companyBWithCurrentSupervisor,
  personnelChanges: [
    {
      date: "2025-01-01",
      item: "主要人员变更",
      role: "主要人员",
      before: "",
      after: "甲 [新增]",
      joined: ["甲"],
      left: [],
    },
  ],
};
