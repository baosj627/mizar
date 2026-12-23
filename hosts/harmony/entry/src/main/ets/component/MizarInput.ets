// Copyright 2025 The Lynx Authors. All rights reserved.
// Licensed under the Apache License, Version 2.0.
// Based on the official Lynx Explorer custom-input integration pattern.
// Mizar modifications: public UI-query setters, real single/multiline ArkUI
// controls, theme colors, length/type/disabled props and normalized events.
import { EventHandlerArray, IContext, LynxUIMethodConstants, UIBase } from '@lynx/lynx';

interface InputDetail { value: string; isComposing?: boolean }
interface SetValueArguments { value: string }
interface SelectionArguments { selectionStart: number; selectionEnd: number }
interface SelectionDetail { start: number; end: number; textLength: number | null; isComposing: boolean | null; timestamp: number }
interface SelectionRequest { start: number; end: number; replied: boolean; timer: number; callback: (code: number, res: Object) => void }
const INPUT_UNLIMITED = 2147483647;
const SELECTION_LIMIT = 1048576;

// The Mizar theme uses CSS #RRGGBB / #RRGGBBAA, while ArkUI's eight-digit
// ResourceColor HEX is #AARRGGBB (official ArkUI ResourceColor contract):
// https://github.com/openharmony/docs/blob/master/zh-cn/application-dev/reference/apis-arkui/arkui-ts/ts-types.md#resourcecolor
// Convert only these native text/hint props, never Lynx CSS/background values.
function inputArkUIColor(value: Object): string | undefined {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) return undefined;
  const color = value as string;
  return color.length === 9 ? '#' + color.slice(7, 9) + color.slice(1, 7) : color;
}

@ObservedV2
class InputState {
  @Trace text: string = '';
  @Trace placeholder: string = '';
  @Trace disabled: boolean = false;
  @Trace multiline: boolean = false;
  @Trace maxlength: number = INPUT_UNLIMITED;
  @Trace type: string = 'text';
  @Trace password: boolean = false;
  @Trace textColor: ResourceColor = $r('sys.color.font_primary');
  @Trace placeholderColor: ResourceColor = $r('sys.color.font_secondary');
  @Trace paddingTop: number = 0;
  @Trace paddingRight: number = 0;
  @Trace paddingBottom: number = 0;
  @Trace paddingLeft: number = 0;
}

@ComponentV2
struct InputView {
  @Param @Require ui: MizarInput;
  @Param @Require state: InputState;
  @Local text: string = '';

  @Monitor('state.text')
  onControlledValueChanged(): void {
    if (this.text !== this.state.text) this.text = this.state.text;
  }

  aboutToAppear(): void { this.text = this.state.text; }

  build() {
    if (this.state.multiline) {
    TextArea({ text: this.text, placeholder: this.state.placeholder, controller: this.ui.areaController })
      .id(this.ui.sign.toString())
      .width('100%').height('100%')
      .backgroundColor(Color.Transparent)
      .borderRadius(0)
      .fontColor(this.state.textColor).placeholderColor(this.state.placeholderColor).fontSize(15)
      .type(this.ui.areaType()).maxLength(this.state.maxlength)
      .padding({ top: this.state.paddingTop, right: this.state.paddingRight,
        bottom: this.state.paddingBottom, left: this.state.paddingLeft })
      .enabled(!this.state.disabled)
      .onChange((value: string, preview?: PreviewText): void => { this.text = value; this.ui.input(value, preview); })
      .onFocus((): void => { this.ui.focused(); })
      .onBlur((): void => { this.ui.blurred(); })
      .onTextSelectionChange((start: number, end: number): void => { this.ui.selectionChanged(start, end); })
      .onSubmit((): void => { this.ui.confirmed(); })
    } else {
    TextInput({ text: this.text, placeholder: this.state.placeholder, controller: this.ui.controller })
      .id(this.ui.sign.toString())
      .width('100%').height('100%')
      .backgroundColor(Color.Transparent)
      .borderRadius(0)
      .fontColor(this.state.textColor).placeholderColor(this.state.placeholderColor).fontSize(15)
      .type(this.ui.inputType()).showPasswordIcon(false).maxLength(this.state.maxlength)
      .padding({ top: this.state.paddingTop, right: this.state.paddingRight,
        bottom: this.state.paddingBottom, left: this.state.paddingLeft })
      .enabled(!this.state.disabled)
      .onChange((value: string, preview?: PreviewText): void => { this.text = value; this.ui.input(value, preview); })
      .onFocus((): void => { this.ui.focused(); })
      .onBlur((): void => { this.ui.blurred(); })
      .onTextSelectionChange((start: number, end: number): void => { this.ui.selectionChanged(start, end); })
      .onSubmit((): void => { this.ui.confirmed(); })
    }
  }
}

@Builder
function buildMizarInput(ui: UIBase): void {
  InputView({ ui: ui as MizarInput, state: (ui as MizarInput).state });
}

export class MizarInput extends UIBase {
  readonly controller: TextInputController = new TextInputController();
  readonly areaController: TextAreaController = new TextAreaController();
  readonly state: InputState = new InputState();
  readonly builder: WrappedBuilder<[UIBase]> = wrapBuilder<[UIBase]>(buildMizarInput);
  private retired: boolean = false;
  private composing: boolean = false;
  private actualFocused: boolean = false;
  private actualTextLength: number | null = null;
  private selectionObserved: SelectionDetail | undefined;
  private selectionRequest: SelectionRequest | undefined;

  constructor(context: IContext, param?: Object) { super(context, param); }

  inputType(): InputType {
    if (this.state.password || this.state.type === 'password') return InputType.Password;
    if (this.state.type === 'number') return InputType.Number;
    if (this.state.type === 'digit') return InputType.NUMBER_DECIMAL;
    return InputType.Normal;
  }
  areaType(): TextAreaType {
    if (this.state.type === 'number') return TextAreaType.NUMBER;
    if (this.state.type === 'digit') return TextAreaType.NUMBER_DECIMAL;
    // ArkUI TextArea has no password enum. Multiline passwords are not
    // advertised; the public password control is the actual TextInput above.
    return TextAreaType.NORMAL;
  }
  input(value: string, preview?: PreviewText): void {
    if (this.retired || this.state.disabled) return;
    // Only a real ArkUI text event establishes length. Controlled props do not.
    if (this.actualTextLength !== value.length || value !== this.state.text) this.selectionObserved = undefined;
    this.actualTextLength = value.length;
    const composing = preview !== undefined && preview.value.length > 0;
    // Only the current actual state can acknowledge a declarative setter. No
    // prefix/history filtering; later user edits with that text remain valid.
    if (value === this.state.text && composing === this.composing) return;
    this.state.text = value; this.composing = composing;
    const detail: InputDetail = { value: value };
    if (preview !== undefined) detail.isComposing = composing;
    this.sendCustomEvent('input', detail, 'detail');
  }
  focused(): void {
    if (this.retired) return;
    this.actualFocused = true;
    this.setFocusedUI(); const detail: InputDetail = { value: this.state.text };
    this.sendCustomEvent('focus', detail, 'detail');
  }
  blurred(): void {
    if (this.retired) return;
    this.actualFocused = false; this.invalidateSelection();
    this.composing = false; this.unsetFocusedUI(); const detail: InputDetail = { value: this.state.text };
    this.sendCustomEvent('blur', detail, 'detail');
  }
  confirmed(): void {
    if (this.retired || this.state.disabled) return;
    const detail: InputDetail = { value: this.state.text };
    this.sendCustomEvent('confirm', detail, 'detail');
  }

  private selectionReply(request: SelectionRequest, code: number): void {
    if (request.replied) return; request.replied = true; clearTimeout(request.timer);
    try { request.callback(code, new Object()); } catch { /* Callback consumers cannot replay a native setter. */ }
  }
  private invalidateSelection(): void {
    this.selectionObserved = undefined; this.actualTextLength = null;
    if (this.selectionRequest) this.selectionReply(this.selectionRequest, LynxUIMethodConstants.INVALID_STATE_ERROR);
    // A logical failure is not proof the ArkUI setter has stopped. Keep its
    // physical slot until the matching event or this exact UI is destroyed.
  }
  selectionChanged(start: number, end: number): void {
    if (this.retired || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || end > SELECTION_LIMIT) return;
    const valid = !this.state.disabled && (this.actualTextLength === null || end <= this.actualTextLength);
    if (valid) {
      const detail: SelectionDetail = { start: start, end: end, textLength: this.actualTextLength,
        isComposing: this.actualTextLength === null ? null : this.composing, timestamp: Date.now() };
      // Publish the observed state before an ACK can reenter a real getter.
      this.selectionObserved = detail;
    }
    const request = this.selectionRequest;
    if (request && start === request.start && end === request.end) {
      this.selectionRequest = undefined;
      this.selectionReply(request, this.actualFocused && valid && !this.composing ? LynxUIMethodConstants.SUCCESS : LynxUIMethodConstants.INVALID_STATE_ERROR);
    }
  }

  override focusable(): boolean { return !this.retired && !this.state.disabled; }

  override layout(_x: number, _y: number, _width: number, _height: number, paddingLeft: number,
    paddingTop: number, paddingRight: number, paddingBottom: number, _marginLeft: number,
    _marginTop: number, _marginRight: number, _marginBottom: number, _sticky?: number[]): void {
    this.state.paddingTop = this.px2vpIfNeeded(paddingTop);
    this.state.paddingRight = this.px2vpIfNeeded(paddingRight);
    this.state.paddingBottom = this.px2vpIfNeeded(paddingBottom);
    this.state.paddingLeft = this.px2vpIfNeeded(paddingLeft);
  }

  override update(props: Object, events?: EventHandlerArray[]): void {
    if (this.retired) return;
    super.update(props, events);
    const values = props as Record<string, Object>;
    for (const entry of Object.entries(values)) {
      const key = entry[0];
      const value = entry[1];
      if (key === 'value' || key === 'controlledvalue') {
        const next = typeof value === 'string' ? value as string : '';
        if (next !== this.state.text) this.invalidateSelection();
        this.state.text = next;
      }
      else if (key === 'placeholder') this.state.placeholder = typeof value === 'string' ? value as string : '';
      else if (key === 'disabled') { this.state.disabled = value === true || value === 'true'; if (this.state.disabled) this.invalidateSelection(); }
      else if (key === 'password') this.state.password = value === true || value === 'true';
      else if (key === 'type') this.state.type = typeof value === 'string' ? value as string : 'text';
      else if (key === 'maxlength' || key === 'max-length' || key === 'maxLength') {
        this.state.maxlength = typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), INPUT_UNLIMITED) : INPUT_UNLIMITED;
      }
      else if (['text-color', 'textColor', 'color'].includes(key)) {
        const color = inputArkUIColor(value);
        if (color !== undefined) this.state.textColor = color;
        else if (value === null || value === undefined) this.state.textColor = $r('sys.color.font_primary');
      }
      else if (['placeholder-color', 'placeholderColor', 'placeholdercolor'].includes(key)) {
        const color = inputArkUIColor(value);
        if (color !== undefined) this.state.placeholderColor = color;
        else if (value === null || value === undefined) this.state.placeholderColor = $r('sys.color.font_secondary');
      }
    }
  }

  override onNodeReady(): void { this.builderNode?.update(this); }

  override invokeMethod(method: string, params: Object, callback: (code: number, res: Object) => void): boolean {
    if (!['setValue', 'getValue', 'focus', 'blur', 'getSelection', 'setSelectionRange'].includes(method)) return false;
    if (this.retired) { callback(LynxUIMethodConstants.INVALID_STATE_ERROR, new Object()); return true; }
    if (method === 'setValue') {
      const args = params as SetValueArguments;
      if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).some((key: string): boolean => key !== 'value') || typeof args.value !== 'string') {
        callback(LynxUIMethodConstants.PARAM_INVALID, new Object()); return true;
      }
      this.composing = false;
      this.invalidateSelection();
      this.state.text = args.value;
    } else if (method === 'getValue') {
      const detail: InputDetail = { value: this.state.text, isComposing: this.composing };
      callback(LynxUIMethodConstants.SUCCESS, detail); return true;
    } else if (method === 'getSelection') {
      if (!params || typeof params !== 'object' || Array.isArray(params) || Object.keys(params).length !== 0) { callback(LynxUIMethodConstants.PARAM_INVALID, new Object()); return true; }
      const current = this.selectionObserved;
      if (!this.actualFocused || this.state.disabled || !current) { callback(LynxUIMethodConstants.METHOD_NOT_FOUND, new Object()); return true; }
      // Return only actual-event metadata. No text/model is exposed by this API.
      const snapshot: SelectionDetail = { start: current.start, end: current.end, textLength: this.actualTextLength, isComposing: this.actualTextLength === null ? null : this.composing, timestamp: current.timestamp };
      callback(LynxUIMethodConstants.SUCCESS, snapshot); return true;
    } else if (method === 'setSelectionRange') {
      const args = params as SelectionArguments;
      if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length !== 2 || Object.keys(args).some((key: string): boolean => key !== 'selectionStart' && key !== 'selectionEnd') || !Number.isSafeInteger(args.selectionStart) || !Number.isSafeInteger(args.selectionEnd) || args.selectionStart < 0 || args.selectionEnd < args.selectionStart || args.selectionEnd > SELECTION_LIMIT) { callback(LynxUIMethodConstants.PARAM_INVALID, new Object()); return true; }
      if (!this.actualFocused || this.state.disabled || this.actualTextLength === null || this.composing || args.selectionEnd > this.actualTextLength) { callback(LynxUIMethodConstants.INVALID_STATE_ERROR, new Object()); return true; }
      if (this.selectionRequest) { callback(LynxUIMethodConstants.OPERATION_ERROR, new Object()); return true; }
      if (this.selectionObserved && this.selectionObserved.start === args.selectionStart && this.selectionObserved.end === args.selectionEnd) { callback(LynxUIMethodConstants.SUCCESS, new Object()); return true; }
      const request: SelectionRequest = { start: args.selectionStart, end: args.selectionEnd, replied: false, timer: 0, callback: callback };
      this.selectionRequest = request;
      request.timer = setTimeout((): void => { if (this.selectionRequest === request) this.selectionReply(request, LynxUIMethodConstants.OPERATION_ERROR); }, 1800);
      try { if (this.state.multiline) this.areaController.setTextSelection(request.start, request.end); else this.controller.setTextSelection(request.start, request.end); }
      catch { this.selectionReply(request, LynxUIMethodConstants.OPERATION_ERROR); }
      return true; // A method dispatch is not a matching OS-selection receipt.
    } else if (method === 'focus') {
      if (this.state.disabled || !focusControl.requestFocus(this.sign.toString())) {
        callback(LynxUIMethodConstants.OPERATION_ERROR, new Object()); return true;
      }
    } else if (method === 'blur') {
      if (this.state.multiline) this.areaController.stopEditing(); else this.controller.stopEditing();
    }
    callback(LynxUIMethodConstants.SUCCESS, new Object());
    return true;
  }
  override dispose(): void { this.retired = true; this.actualFocused = false; this.composing = false; this.invalidateSelection(); this.selectionRequest = undefined; super.dispose(); }
}

/** A separate registered UI backed by a real ArkUI TextArea, not a line shim. */
export class MizarTextarea extends MizarInput {
  constructor(context: IContext, param?: Object) { super(context, param); this.state.multiline = true; }
}
