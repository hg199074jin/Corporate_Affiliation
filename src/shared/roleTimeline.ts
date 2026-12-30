import { normalizePersonName } from "./normalize";
import type { CompanyCapture, PersonnelRoleCategory } from "./types";

export interface RoleInterval {
  name: string;
  personKey: string;
  roleLabel: string;
  startDate: string | null;
  endDate: string | null;
}

type RoleCategory = PersonnelRoleCategory | "股东";

const ROLE_CATEGORIES: readonly RoleCategory[] = ["法定代表人", "财务负责人", "主要人员", "股东"];

interface CurrentPerson {
  name: string;
  roles: Set<string>;
}

interface HistoryEvent {
  date: string;
  type: "joined" | "left";
}

interface HistoryPerson {
  name: string;
  events: HistoryEvent[];
}

export function buildRoleIntervals(company: CompanyCapture): RoleInterval[] {
  const current = new Map<RoleCategory, Map<string, CurrentPerson>>();
  const history = new Map<RoleCategory, Map<string, HistoryPerson>>();
  const terminationDate =
    company.statusAttention?.kind === "cancellation" && company.statusAttention.date
      ? company.statusAttention.date
      : null;

  const addCurrent = (category: RoleCategory, rawName: string | null | undefined, roleLabel: string): void => {
    const name = cleanName(rawName);
    const personKey = normalizePersonName(name);
    if (!name || !personKey) {
      return;
    }
    let people = current.get(category);
    if (!people) {
      people = new Map();
      current.set(category, people);
    }
    let person = people.get(personKey);
    if (!person) {
      person = { name, roles: new Set() };
      people.set(personKey, person);
    }
    person.roles.add(roleLabel);
  };

  addCurrent("法定代表人", company.legalRepresentative, "法定代表人");
  for (const executive of company.executives ?? []) {
    const role = cleanText(executive.role);
    if (role !== "财务负责人") {
      addCurrent("主要人员", executive.name, role || "主要人员");
    }
    if (role.includes("财务负责人")) {
      addCurrent("财务负责人", executive.name, "财务负责人");
    }
  }
  for (const shareholder of company.shareholders ?? []) {
    addCurrent("股东", shareholder, "股东");
  }

  const addEvent = (category: RoleCategory, rawName: string | null | undefined, date: string, type: HistoryEvent["type"]): void => {
    const name = cleanName(rawName);
    const personKey = normalizePersonName(name);
    if (!name || !personKey) {
      return;
    }
    let people = history.get(category);
    if (!people) {
      people = new Map();
      history.set(category, people);
    }
    let person = people.get(personKey);
    if (!person) {
      person = { name, events: [] };
      people.set(personKey, person);
    }
    person.events.push({ date, type });
  };

  for (const record of company.personnelChanges ?? []) {
    if (!ROLE_CATEGORIES.includes(record.role)) {
      continue;
    }
    for (const name of record.joined ?? []) {
      addEvent(record.role, name, record.date, "joined");
    }
    for (const name of record.left ?? []) {
      addEvent(record.role, name, record.date, "left");
    }
  }
  for (const record of company.shareholderChanges ?? []) {
    for (const name of record.joined ?? []) {
      addEvent("股东", name, record.date, "joined");
    }
    for (const name of record.left ?? []) {
      addEvent("股东", name, record.date, "left");
    }
  }

  const categories = new Set<RoleCategory>([...current.keys(), ...history.keys()]);
  const intervals: RoleInterval[] = [];

  for (const category of categories) {
    const currentPeople = current.get(category) ?? new Map<string, CurrentPerson>();
    const historyPeople = history.get(category) ?? new Map<string, HistoryPerson>();
    const keys = new Set<string>([...currentPeople.keys(), ...historyPeople.keys()]);

    for (const personKey of keys) {
      const currentPerson = currentPeople.get(personKey);
      const historyPerson = historyPeople.get(personKey);
      const personName = currentPerson?.name ?? historyPerson?.name ?? personKey;

      const roleLabelFor = (ongoing: boolean): string => {
        if (ongoing && currentPerson && currentPerson.roles.size > 0) {
          return Array.from(currentPerson.roles).join("、");
        }
        return category === "主要人员" ? "主要人员（原具体职务未公示）" : category;
      };

      const pushInterval = (startDate: string | null, endDate: string | null): void => {
        if (startDate && endDate && startDate >= endDate) {
          return;
        }
        intervals.push({
          name: personName,
          personKey,
          roleLabel: roleLabelFor(endDate === null),
          startDate,
          endDate,
        });
      };

      const uniqueEvents = new Map<string, HistoryEvent>();
      for (const event of historyPerson?.events ?? []) {
        uniqueEvents.set(`${event.date}|${event.type}`, event);
      }
      const sortedEvents = Array.from(uniqueEvents.values()).sort((left, right) => {
        if (left.date !== right.date) {
          return left.date.localeCompare(right.date);
        }
        if (left.type === right.type) {
          return 0;
        }
        return left.type === "left" ? -1 : 1;
      });

      let active = false;
      let openStart: string | null = null;
      for (const event of sortedEvents) {
        if (event.type === "left") {
          if (active) {
            pushInterval(openStart, event.date);
            active = false;
            openStart = null;
          } else {
            pushInterval(null, event.date);
          }
        } else if (!active) {
          active = true;
          openStart = event.date;
        }
      }

      if (currentPerson) {
        if (terminationDate) {
          pushInterval(openStart, terminationDate);
        } else if (active) {
          pushInterval(openStart, null);
        } else {
          pushInterval(null, null);
        }
      } else if (active) {
        const lastEventDate = sortedEvents[sortedEvents.length - 1]?.date ?? null;
        if (openStart && lastEventDate && openStart < lastEventDate) {
          pushInterval(openStart, lastEventDate);
        }
      }
    }
  }

  const deduped = new Map<string, RoleInterval>();
  for (const interval of intervals) {
    const key = `${interval.personKey}|${interval.startDate ?? ""}|${interval.endDate ?? ""}|${interval.roleLabel}`;
    if (!deduped.has(key)) {
      deduped.set(key, interval);
    }
  }
  return Array.from(deduped.values());
}

export function formatRoleInterval(interval: RoleInterval): string {
  const range = `${interval.startDate ?? "起始未公示"} 至 ${interval.endDate ?? "至今"}`;
  return `${interval.roleLabel}（${range}）`;
}

function cleanName(value: string | null | undefined): string {
  return cleanText(value);
}

function cleanText(value: string | null | undefined): string {
  return value?.normalize("NFKC").replace(/\s+/g, " ").trim() ?? "";
}
