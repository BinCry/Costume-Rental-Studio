interface BlockLike {
  unitId?: string;
  status: string;
  until: string;
}

/**
 * Text for the "Lịch xử lý" column. The unit list from the API carries no blocks, so the
 * branch schedule is matched by unit id; sample units carry their own blocks.
 */
export function unitScheduleSummary(
  unit: { apiId?: string; blocks: BlockLike[] },
  branchBlocks: BlockLike[],
  now = Date.now(),
) {
  const own = unit.apiId ? branchBlocks.filter((block) => block.unitId === unit.apiId) : [];
  const open = [...unit.blocks, ...own].filter(
    (block) => block.status !== 'COMPLETED' && block.status !== 'CANCELLED',
  );
  if (!open.length) return 'Không có';
  const late = open.filter((block) => new Date(block.until).getTime() < now).length;
  return late ? `${open.length} việc đang mở · ${late} quá giờ` : `${open.length} việc đang mở`;
}
