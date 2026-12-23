export const available: () => boolean;
/** 0 is the actual OH_Drawing registration ACK. Negative codes mean no OS call;
 * positive failure status retains native immutable backing/process quota.
 */
export const registerFont: (family: string, bytes: ArrayBuffer) => number;
