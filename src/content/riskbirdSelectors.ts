export const riskbirdSelectors = {
  companyName: ['[data-riskbird-field="companyName"]', "h1"],
  companyNameHeader: [".info-basic-name .info-basic-grow-bold", ".info-basic-name .xs-clip-text"],
  statusChip: [".info-basic-name .popover-tag .before-text", ".info-basic-name .popover-tag"],
  phones: ['[data-riskbird-field="phones"]'],
  executives: ['[data-riskbird-field="executives"] table tbody tr', ".main-person table tbody tr"],
} as const;

export const riskbirdLabelKeywords = {
  status: ["登记状态", "经营状态", "企业状态"],
  establishmentDate: ["成立日期"],
  legalRepresentative: ["法定代表人", "负责人", "经营者"],
  address: ["注册地址", "住所", "经营场所"],
  phones: ["电话", "联系电话"],
  email: ["邮箱", "电子邮箱"],
  website: ["官网", "官方网站", "网址"],
} as const;
