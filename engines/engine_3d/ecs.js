/**
 * Universal Entity-Component-System container and Configuration Settings Grid resolver.
 * Strictly domain-agnostic state management primitives.
 */

import { clamp } from "./math3d.js";

export class ECSWorld {
  constructor() {
    this._nextEntityId = 1;
    this._alive = new Set();
    this._tags = new Map();
    this._stores = new Map();
    this._listeners = new Map();
    this._eventQueue = [];
  }

  createEntity(tag = "entity") {
    const id = this._nextEntityId++;
    this._alive.add(id);
    this._tags.set(id, tag);
    return id;
  }

  destroyEntity(id) {
    if (!this._alive.has(id)) return false;
    this._alive.delete(id);
    this._tags.delete(id);
    for (const store of this._stores.values()) {
      store.delete(id);
    }
    return true;
  }

  isAlive(id) {
    return this._alive.has(id);
  }

  getTag(id) {
    return this._tags.get(id) || "";
  }

  addComponent(id, componentName, payload) {
    if (!this._alive.has(id)) return null;
    let store = this._stores.get(componentName);
    if (!store) {
      store = new Map();
      this._stores.set(componentName, store);
    }
    store.set(id, payload);
    return payload;
  }

  getComponent(id, componentName) {
    const store = this._stores.get(componentName);
    return store ? store.get(id) : undefined;
  }

  hasComponent(id, componentName) {
    const store = this._stores.get(componentName);
    return Boolean(store && store.has(id));
  }

  removeComponent(id, componentName) {
    const store = this._stores.get(componentName);
    if (store) store.delete(id);
  }

  query(...componentNames) {
    if (componentNames.length === 0) return Array.from(this._alive);
    const stores = [];
    for (let i = 0; i < componentNames.length; i++) {
      const store = this._stores.get(componentNames[i]);
      if (!store || store.size === 0) return [];
      stores.push(store);
    }
    stores.sort((a, b) => a.size - b.size);
    const smallest = stores[0];
    const results = [];
    for (const id of smallest.keys()) {
      let match = true;
      for (let i = 1; i < stores.length; i++) {
        if (!stores[i].has(id)) {
          match = false;
          break;
        }
      }
      if (match) results.push(id);
    }
    return results;
  }

  countEntities() {
    return this._alive.size;
  }

  emit(topic, payload) {
    this._eventQueue.push({ topic, payload });
    const handlers = this._listeners.get(topic);
    if (handlers) {
      for (let i = 0; i < handlers.length; i++) {
        handlers[i](payload);
      }
    }
  }

  on(topic, handler) {
    let handlers = this._listeners.get(topic);
    if (!handlers) {
      handlers = [];
      this._listeners.set(topic, handlers);
    }
    handlers.push(handler);
    return () => {
      const idx = handlers.indexOf(handler);
      if (idx >= 0) handlers.splice(idx, 1);
    };
  }

  drainEvents() {
    if (this._eventQueue.length === 0) return [];
    const batch = this._eventQueue;
    this._eventQueue = [];
    return batch;
  }

  clear() {
    this._nextEntityId = 1;
    this._alive.clear();
    this._tags.clear();
    this._stores.clear();
    this._eventQueue = [];
  }
}

function isPlainObject(val) {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

export function deepMerge(base, override) {
  if (!isPlainObject(base)) return override !== undefined ? structuredClone(override) : base;
  const out = structuredClone(base);
  if (!isPlainObject(override)) return out;
  for (const key of Object.keys(override)) {
    const ov = override[key];
    if (isPlainObject(ov) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], ov);
    } else if (ov !== undefined) {
      out[key] = structuredClone(ov);
    }
  }
  return out;
}

function getByPath(obj, dottedPath) {
  const parts = dottedPath.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length; i++) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = cur[parts[i]];
  }
  return cur;
}

function setByPath(obj, dottedPath, value) {
  const parts = dottedPath.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur || typeof cur !== "object") return;
    cur = cur[parts[i]];
  }
  if (cur && typeof cur === "object") {
    cur[parts[parts.length - 1]] = value;
  }
}

/**
 * Resolves a verified cell from a NodeGrid JSON specification, merges cartridge overrides,
 * and enforces runtime ParameterBounds clamping.
 */
export class GridConfigResolver {
  static resolve(gridSpec, cellName = null, overrideSection = null) {
    const chosenCell = cellName || gridSpec.active_cell || Object.keys(gridSpec.cells || {})[0];
    const baseCell = gridSpec.cells && gridSpec.cells[chosenCell];
    if (!baseCell) {
      throw new Error(`GridConfigResolver: unknown grid cell "${chosenCell}"`);
    }
    const merged = overrideSection ? deepMerge(baseCell, overrideSection) : structuredClone(baseCell);
    const bounds = gridSpec.bounds || {};
    for (const [pathKey, range] of Object.entries(bounds)) {
      const val = getByPath(merged, pathKey);
      if (typeof val === "number" && Number.isFinite(val)) {
        const clamped = clamp(val, range.min, range.max);
        setByPath(merged, pathKey, clamped);
      }
    }
    return {
      cellName: chosenCell,
      schemaId: gridSpec.schema_id || "teleion.engine_3d.grid.v1",
      ledger: gridSpec.ledger || { state: "verified", generation: 1 },
      config: merged
    };
  }
}
