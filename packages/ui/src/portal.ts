export type MzPortalScope = 'page' | 'app';
export interface MzRootPortalProps { modelValue?: boolean; scope?: MzPortalScope; /** Non-modal transport: only explicitly interactive descendants receive input. */ passthrough?: boolean; /** Internal surface owner: consume back using this layer's actual visual order. */ backHandler?: () => void | Promise<void> }
export type MzFullScreenCloseReason = 'close' | 'back' | 'page-hide';
export interface MzFullScreenProps { modelValue: boolean; scope?: MzPortalScope; title?: string; showClose?: boolean; closeOnBack?: boolean }
