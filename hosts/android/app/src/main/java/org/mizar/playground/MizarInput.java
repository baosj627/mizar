package org.mizar.playground;

import com.lynx.react.bridge.JavaOnlyMap;
import com.lynx.tasm.behavior.Behavior;
import com.lynx.tasm.behavior.LynxContext;
import com.lynx.tasm.behavior.StylesDiffMap;
import com.lynx.tasm.behavior.shadow.ShadowNode;
import com.lynx.tasm.behavior.ui.LynxUI;
import com.lynx.xelement.input.LynxUIInput;
import com.lynx.xelement.input.LynxUIInputShadowNode;

/** Adds a portable controlled-value prop to official XElement 4.1's input. */
public final class MizarInput extends LynxUIInput {
    public MizarInput(LynxContext context) { super(context); }

    @Override public void updatePropertiesInterval(StylesDiffMap props) {
        super.updatePropertiesInterval(props);
        if (props == null) return;
        String key = props.hasKey("controlledvalue") ? "controlledvalue" : "value";
        if (!props.hasKey(key)) return;
        String text = props.isNull(key) ? "" : props.getString(key);
        if (text == null) text = "";
        // Avoid resetting selection when JS simply acknowledges a user's input.
        if (text.contentEquals(getView().getText())) return;
        JavaOnlyMap arguments = new JavaOnlyMap();
        arguments.putString("value", text);
        // SDK setValue is final and emits input independently of its empty
        // afterTextDidChanged hook; current acknowledgements are deduped by
        // the shared input controller rather than pretending this stops them.
        setValue(arguments, null);
    }

    public static Behavior behavior(String tag) {
        return new Behavior(tag) {
            @Override public LynxUI createUI(LynxContext context) { return new MizarInput(context); }
            @Override public ShadowNode createShadowNode() { return new LynxUIInputShadowNode(); }
        };
    }
}
