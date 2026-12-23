export function validateVibrateShort(input?:unknown):{type:'light'|'medium'|'heavy'};
export function validateVibration(input:unknown):{duration:number};
export function validateScreenBrightness(input:unknown):{value:number};
export function validateFeedbackNoArgs(input?:unknown):void;
export function validateNotificationFeedback(input:unknown):{type:'success'|'warning'|'error'};
export function validateHapticCapabilities(input:unknown,declared?:{selectionFeedback?:boolean;notificationFeedback?:boolean}):{
  platform:'android'|'ios'|'harmony'|'web'|'mp-weixin'|'mp-alipay';vibrateShort:boolean;vibrateLong:boolean;shortTypes:('light'|'medium'|'heavy')[];
  intensityControl:boolean;hardware:boolean|null;selectionFeedback:boolean;notificationFeedback:boolean;notificationTypes:('success'|'warning'|'error')[];
};
