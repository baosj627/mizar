/** 同一滚动 owner 内只能由一列修正可见锚点，避免多列异步测高反复争抢位置。 */
interface AnchorGeometry { origin: number; height: number; left: number }
interface AnchorCandidate { active(): boolean; top(): number; geometry(): AnchorGeometry | undefined }
interface AnchorCorrection { top: number; apply(): void }
interface AnchorGroup { members: Set<AnchorCandidate>; pending: Map<AnchorCandidate, AnchorCorrection> }
const owners = new WeakMap<object, AnchorGroup>();

function flush(group: AnchorGroup) {
  for (const [member, correction] of group.pending) {
    if (!member.active() || Math.abs(member.top() - correction.top) > .5) group.pending.delete(member);
  }
  if (!group.pending.size) return;
  // 不依赖查询完成顺序决定主列：首次尚未量测的列也必须参与位置比较。
  const active = [...group.members].filter(member => member.active());
  if (active.some(member => !member.geometry())) return;
  const top = group.pending.values().next().value!.top;
  let selected: AnchorCandidate | undefined, left = Infinity;
  for (const member of active) {
    const geometry = member.geometry()!;
    if (top < geometry.origin || top >= geometry.origin + geometry.height) continue;
    if (!selected || geometry.left < left) { selected = member; left = geometry.left; }
  }
  const correction = selected ? group.pending.get(selected) : undefined;
  // 同屏另一列的变化不能接着覆盖主列，后续真实滚动再建立新的锚点。
  group.pending.clear();
  correction?.apply();
}

export function registerVirtualListAnchor(owner: object, candidate: AnchorCandidate) {
  let group = owners.get(owner);
  if (!group) { group = { members: new Set(), pending: new Map() }; owners.set(owner, group); }
  group.members.add(candidate); let disposed = false;
  return {
    correct(top: number, apply: () => void) {
      if (disposed || !candidate.active() || !Number.isFinite(top)) return;
      group!.pending.set(candidate, { top, apply }); flush(group!);
    },
    refresh() { if (!disposed) flush(group!); },
    dispose() {
      if (disposed) return; disposed = true; group!.members.delete(candidate); group!.pending.delete(candidate);
      if (!group!.members.size) owners.delete(owner); else flush(group!);
    },
  };
}
