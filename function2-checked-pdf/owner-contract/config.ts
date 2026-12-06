import {createHash} from 'node:crypto';

type ParentRule = {of: string[]; per: [number, number]; per_by_variant?: Record<string, {min: number; max: number}>; optional?: boolean; relation?: string};
type Entry = {
  entry_id: string; class?: string; min_count: number; max_count: number; allowed_variants: string[];
  parent?: ParentRule; gate?: string;
};
type Catalog = {
  library_version: '0.5';
  dimensions: Record<string, {v: Record<string, [number, number, number, string?]>}>;
  room_types: Record<string, [string, string[]] | null>;
  profiles: Record<string, {entries: Entry[]}>;
  rules: {omission_reason_codes: string[]};
};

export const digest = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');

// Authored class fixture dimensions. Independent of the private furniture library.
const library: Catalog = {
  library_version: '0.5',
  dimensions: {
    sofa: {v: {loveseat: [1500, 900, 850]}},
    media_console: {v: {standard: [1400, 400, 500]}},
    freestanding_tv: {v: {tv55: [1200, 100, 700]}},
    bed: {v: {queen: [1500, 2000, 650]}},
    nightstand: {v: {standard: [500, 400, 550]}},
    desk: {v: {standard: [1100, 600, 750]}},
    wardrobe: {v: {sliding_wide: [1800, 600, 2000]}},
  },
  room_types: {living: ['living', ['sofa']], hallway: null, bedroom: ['bedroom', ['bed']]},
  profiles: {
    living: {entries: [
      {entry_id: 'sofa', min_count: 1, max_count: 1, allowed_variants: ['loveseat']},
      {entry_id: 'media_console', min_count: 0, max_count: 1, allowed_variants: ['standard']},
      {entry_id: 'freestanding_tv', min_count: 0, max_count: 1, allowed_variants: ['tv55'],
        parent: {of: ['media_console'], per: [0, 1], relation: 'mounted_on'}},
    ]},
    bedroom: {entries: [
      {entry_id: 'bed', min_count: 1, max_count: 1, allowed_variants: ['queen']},
      {entry_id: 'nightstand', min_count: 0, max_count: 2, allowed_variants: ['standard'], parent: {of: ['bed'], per: [0, 2]}},
      {entry_id: 'desk', min_count: 0, max_count: 1, allowed_variants: ['standard']},
      {entry_id: 'wardrobe', min_count: 0, max_count: 1, allowed_variants: ['sliding_wide']},
    ]},
  },
  rules: {omission_reason_codes: []},
};
export function loadOwnerContract() {
  const prompt = 'Offline class mock. Return the fixture candidates for the geometry checker.';
  const libraryJson = JSON.stringify(library);
  return {version: 'layoutai.function2-owner/v1', prompt, library, libraryJson,
    promptSha256: digest(prompt), librarySha256: digest(libraryJson)} as const;
}
