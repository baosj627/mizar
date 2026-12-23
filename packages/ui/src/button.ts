export function canActivateButton(disabled?: boolean, loading?: boolean): boolean { return !disabled && !loading; }

/** WeChat-only native button action; it cannot be invoked by a scripted tap. */
export type MzButtonOpenType = '' | 'getPhoneNumber' | 'share';
export interface MzGetPhoneNumberEvent {
  detail: { errMsg: string; code?: string; encryptedData?: string; iv?: string };
}
