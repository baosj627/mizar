export interface MzActionSheetItem { value: string; label: string; description?: string; disabled?: boolean; destructive?: boolean }
export function canSelectAction(item: MzActionSheetItem | undefined, open: boolean): item is MzActionSheetItem { return !!item && open && !item.disabled; }
export type MzPopupCloseReason = 'mask' | 'close' | 'back' | 'page-hide';
