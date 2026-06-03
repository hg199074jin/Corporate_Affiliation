const localStorageState: Record<string, unknown> = {};

const storageArea = {
  async get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>> {
    if (!keys) {
      return { ...localStorageState };
    }

    if (typeof keys === "string") {
      return { [keys]: localStorageState[keys] };
    }

    if (Array.isArray(keys)) {
      return Object.fromEntries(keys.map((key) => [key, localStorageState[key]]));
    }

    return Object.fromEntries(Object.entries(keys).map(([key, defaultValue]) => [key, localStorageState[key] ?? defaultValue]));
  },

  async set(items: Record<string, unknown>): Promise<void> {
    Object.assign(localStorageState, items);
  },

  async remove(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      delete localStorageState[key];
    }
  },

  async clear(): Promise<void> {
    for (const key of Object.keys(localStorageState)) {
      delete localStorageState[key];
    }
  },
};

Object.assign(globalThis, {
  chrome: {
    storage: {
      local: storageArea,
    },
  },
});

export {};
