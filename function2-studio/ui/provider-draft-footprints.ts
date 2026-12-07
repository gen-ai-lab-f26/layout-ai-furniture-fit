import {sampleDimensions} from '../sample-dimensions.ts';

export const draftFootprints: Record<string, Record<string, [number, number]>> =
  Object.fromEntries(Object.entries(sampleDimensions).map(([name, entry]) => [
    name,
    Object.fromEntries(Object.entries(entry.v).map(([variant, [width, depth]]) => [variant, [width, depth]])),
  ]));
