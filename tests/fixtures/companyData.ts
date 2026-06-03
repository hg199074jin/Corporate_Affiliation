import type { CompanyCapture } from "../../src/shared/types";

export const activeCompanyWithTwoPhones: CompanyCapture = {
  id: "company-shanghai-yunhe",
  companyName: "上海云合数据科技有限公司",
  shortName: "云合数据",
  status: "存续",
  abnormalDate: null,
  statusAttention: null,
  legalRepresentative: "陈明",
  address: "上海市浦东新区张江高科技园区科苑路88号3幢501室",
  phones: ["021-58961234", "13800138000"],
  email: "contact@yunhedata.cn",
  emails: ["contact@yunhedata.cn"],
  shareholders: [],
  executives: [
    { name: "陈明", role: "执行董事" },
    { name: "李娜", role: "监事" },
    { name: "王磊", role: "经理" },
  ],
  sourceUrl: "https://www.riskbird.com/ent/1234567890abcdef",
  capturedAt: 1762156800000,
  missingFields: [],
  warnings: [],
};

export const activeCompanyWithMatchingPhone: CompanyCapture = {
  id: "company-hangzhou-yunhe",
  companyName: "杭州云禾智能科技有限公司",
  shortName: "杭州云禾",
  status: "存续",
  abnormalDate: null,
  statusAttention: null,
  legalRepresentative: "赵刚",
  address: "浙江省杭州市西湖区文三路478号华星时代广场B座1206室",
  phones: ["13800138000"],
  email: "service@yunhe-ai.com",
  emails: ["service@yunhe-ai.com"],
  shareholders: [],
  executives: [
    { name: "赵刚", role: "执行董事兼总经理" },
    { name: "陈明", role: "监事" },
  ],
  sourceUrl: "https://www.riskbird.com/ent/abcdef1234567890",
  capturedAt: 1762156860000,
  missingFields: [],
  warnings: ["联系电话与已采集企业完全一致"],
};

export const cancelledCompanyWithCancellationDate: CompanyCapture = {
  id: "company-suzhou-jinrui",
  companyName: "苏州锦瑞贸易有限公司",
  shortName: "锦瑞贸易",
  status: "注销",
  abnormalDate: null,
  statusAttention: {
    kind: "cancellation",
    date: "2024-03-15",
    label: "注销",
    rawText: "注销（2024年03月15日）",
  },
  legalRepresentative: "刘芳",
  address: "江苏省苏州市工业园区星湖街328号创意产业园9栋302室",
  phones: ["0512-66778899"],
  email: "finance@jinruitrade.cn",
  emails: ["finance@jinruitrade.cn"],
  shareholders: [],
  executives: [
    { name: "刘芳", role: "法定代表人" },
    { name: "周凯", role: "监事" },
  ],
  sourceUrl: "https://www.riskbird.com/ent/fedcba0987654321",
  capturedAt: 1762156920000,
  missingFields: [],
  warnings: ["企业已注销，注销日期：2024-03-15"],
};

export const unrelatedCompany: CompanyCapture = {
  id: "company-beijing-lanting",
  companyName: "北京兰亭文化传播有限公司",
  shortName: "兰亭文化",
  status: "存续",
  abnormalDate: null,
  statusAttention: null,
  legalRepresentative: "马晓芸",
  address: "北京市朝阳区建国路93号院万达广场8号楼1601室",
  phones: ["010-65881234"],
  email: "info@lantingculture.cn",
  emails: ["info@lantingculture.cn"],
  shareholders: [],
  executives: [
    { name: "马晓芸", role: "执行董事" },
    { name: "孙浩", role: "监事" },
  ],
  sourceUrl: "https://www.riskbird.com/ent/1122334455667788",
  capturedAt: 1762156980000,
  missingFields: [],
  warnings: [],
};

export const companyCaptures: CompanyCapture[] = [
  activeCompanyWithTwoPhones,
  activeCompanyWithMatchingPhone,
  cancelledCompanyWithCancellationDate,
  unrelatedCompany,
];
