// Furniture registry (key = type in LAYOUT). A new piece of furniture = a new module (contract in common.js) registered
// here; every exported object with an id and build() becomes a catalog entry.
import * as instalacje from './instalacje.js';
import * as wiatrolap from './wiatrolap.js';
import * as schody from './schody.js';

export const CATALOG = Object.fromEntries([instalacje, wiatrolap, schody]
  .flatMap(m => Object.values(m)).filter(d => d && typeof d === 'object' && d.id && typeof d.build === 'function').map(d => [d.id, d]));
