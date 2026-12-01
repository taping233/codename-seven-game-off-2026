// Presentation-only groups. BigInt never enters inventory or persistence.
export function deriveBagSupplyWindow({ inventory, page = 0n, windowSize = 48 }) {
  if (!Number.isSafeInteger(windowSize) || windowSize < 1) throw new RangeError('Invalid supply window size');
  const width = BigInt(windowSize);
  let total = 0n;
  const segments = inventory.flatMap((item, sourceIndex) => {
    // Division preserves the original numeric conversion, including BigInt/Symbol errors.
    const value = (item.count || 1) / 1;
    if (value === Infinity) throw new RangeError('Invalid array length');
    const integer = Number.isInteger(value) && value > 0;
    const units = integer ? BigInt(value) : 0n;
    const groups = integer ? (units + 2n) / 3n
      : value > 0 ? BigInt(Math.ceil(value / 3)) : 0n;
    const segment = { sourceIndex, name:item.name, value:item.value, tier:item.tier,
      numericCount:value, groups, tail:integer ? Number(units % 3n || 3n) : null };
    total += groups;
    return segment;
  });
  const pages = total ? (total + width - 1n) / width : 0n;
  const last = pages ? pages - 1n : 0n;
  const current = page < 0n ? 0n : page > last ? last : page;
  const offset = current * width;
  const tiles = [];
  let skip = offset;
  for (const segment of segments) {
    if (skip >= segment.groups) { skip -= segment.groups; continue; }
    let ordinal = skip;
    while (ordinal < segment.groups && tiles.length < windowSize) {
      const count = segment.tail === null
        ? Math.min(3, segment.numericCount - Number(ordinal) * 3)
        : ordinal === segment.groups - 1n ? segment.tail : 3;
      tiles.push({ name:segment.name, value:segment.value, tier:segment.tier, count,
        supply:1, zone:'bag', sourceIndex:segment.sourceIndex, ordinal:ordinal.toString() });
      ordinal++;
    }
    if (tiles.length === windowSize) break;
    skip = 0n;
  }
  return { tiles, pager:{ page:current, pageCount:pages, totalSlots:total, start:offset,
    end:offset + BigInt(tiles.length), windowSize, visible:pages > 1n } };
}
