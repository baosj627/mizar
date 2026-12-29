/** Resource permission errors only. A privacy agreement or failed API check
 * cannot be fixed by sending the user to the device's permission settings. */
export function authorizationError(message: string) {
  if (/cancel|abort|取消/i.test(message)) return 'CANCELLED';
  if (/privacy|隐私|auth(?:oriz\w*)?\s*check|not (?:support|implemented)|restricted|系统限制/i.test(message)) return;
  if (/\b(?:auth(?:oriz(?:ation|e))?|permission|access)\b.{0,24}\b(?:den(?:y|ied)|refus(?:e|ed)|reject(?:ed)?|forbidden)\b|\b(?:den(?:y|ied)|refus(?:e|ed)|reject(?:ed)?)\s+(?:auth\w*|permission|access)\b|\bnot authori[sz]ed\b|(?:拒绝|未允许|没有|未获).{0,10}(?:权限|授权)|(?:权限|授权).{0,6}(?:拒绝|不允许)/i.test(message)) return 'PERMISSION_DENIED';
}
