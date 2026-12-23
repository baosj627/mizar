// H5 独享：手势交给浏览器自己的 range，页面线程只接收连续值和最后一次提交。
export function installWebRangeInput(browser) {
  if (browser.customElements.get('mizar-range-input')) return;
  browser.customElements.define('mizar-range-input', class extends browser.HTMLElement {
    static observedAttributes = ['min', 'max', 'step', 'value', 'disabled', 'aria-label'];
    constructor() {
      super();
      const shadow = this.attachShadow({ mode: 'open' });
      const style = this.ownerDocument.createElement('style');
      // 控件左右各延出半个原生滑块的宽度，使 0 和 100 的中心与可见轨道的两端重合。
      style.textContent = `:host{display:block;position:absolute;left:-12px;right:-12px;top:50%;height:44px;transform:translateY(-50%);z-index:1;touch-action:none}
        input{box-sizing:border-box;width:100%;height:100%;padding:0;margin:0;opacity:0;appearance:none;-webkit-appearance:none;cursor:pointer;touch-action:none;user-select:none}
        input::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px}
        input::-moz-range-thumb{box-sizing:border-box;border:0;width:24px;height:24px}
        input:focus-visible + i{position:absolute;inset:2px 10px;border:2px solid currentColor;border-radius:12px;pointer-events:none}`;
      const input = this.input = this.ownerDocument.createElement('input');
      input.type = 'range';
      shadow.append(style, input, this.ownerDocument.createElement('i'));
      const publish = type => this.dispatchEvent(new browser.CustomEvent(type, { bubbles: true, detail: { value: input.valueAsNumber } }));
      // 使用 input 而不是 change 跟手更新；change 在鼠标/触摸释放或键盘完成一步时提交。
      input.addEventListener('input', () => { this.editing = true; publish('rangechanging'); });
      const finish = () => {
        if (!this.editing) return;
        this.editing = false;
        publish('rangefinish');
      };
      input.addEventListener('change', finish);
      input.addEventListener('pointercancel', finish);
      input.addEventListener('blur', finish);
    }
    attributeChangedCallback(name, _oldValue, value) {
      const input = this.input;
      if (name === 'disabled') { input.disabled = value !== null && value !== 'false'; return; }
      if (name === 'value') {
        // JS 回传的上一帧值不应盖掉手指已经拖到的下一帧，也不能打断浏览器的 change。
        if (!this.editing && value !== null && input.value !== value) input.value = value;
        return;
      }
      if (value === null) input.removeAttribute(name); else input.setAttribute(name, value);
      if (name !== 'aria-label' && !this.editing && this.hasAttribute('value')) input.value = this.getAttribute('value');
    }
    disconnectedCallback() { this.editing = false; }
  });
}
