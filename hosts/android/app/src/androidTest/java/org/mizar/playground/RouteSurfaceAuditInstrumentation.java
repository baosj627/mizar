package org.mizar.playground;

import android.app.Activity;
import android.app.Instrumentation;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.View;
import org.json.JSONObject;
import org.json.JSONArray;
import java.util.ArrayList;

/** 无第三方依赖、只启动隔离 Debug Activity 的真实硬件绘制实验。 */
public final class RouteSurfaceAuditInstrumentation extends Instrumentation {
    private RouteSurfaceAuditActivity activity;
    private final JSONObject report = new JSONObject();
    private boolean externalLaunch;
    private boolean candidate;
    private boolean intersection;
    private boolean business;
    private String businessSeconds;
    private String intersectionBundle;
    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        externalLaunch = arguments != null && "true".equalsIgnoreCase(arguments.getString("externalLaunch"));
        candidate = arguments != null && "true".equalsIgnoreCase(arguments.getString("candidate"));
        intersection = arguments != null && "true".equalsIgnoreCase(arguments.getString("intersection"));
        business = arguments != null && "true".equalsIgnoreCase(arguments.getString("business"));
        businessSeconds = arguments == null ? null : arguments.getString("seconds");
        intersectionBundle = arguments == null ? null : arguments.getString("intersectionBundle");
        start();
    }
    @Override public void onStart() {
        if (business) { BusinessPaintAudit.run(this, externalLaunch, businessSeconds); return; }
        Bundle result = new Bundle(); int code = Activity.RESULT_CANCELED;
        try {
            require(Build.VERSION.SDK_INT >= 26, "本实验仅适用于 API 26+；旧系统不改变生产行为");
            require(externalLaunch, "请传 -e externalLaunch true，由已授权 shell 启动受 DUMP 保护的实验 Activity");
            ActivityMonitor monitor = addMonitor(RouteSurfaceAuditActivity.class.getName(), null, false);
            Bundle ready = new Bundle();
            ready.putString("stream", "\nMIZAR_WAIT_EXTERNAL_ACTIVITY: waiting up to 10 seconds\n");
            sendStatus(1, ready);
            Activity opened;
            try { opened = monitor.waitForActivityWithTimeout(10000); }
            finally { removeMonitor(monitor); }
            require(opened instanceof RouteSurfaceAuditActivity,
                "10秒内未收到 shell 启动的实验 Activity；未更改设备安全设置，也不使用跨包 startActivitySync");
            activity = (RouteSurfaceAuditActivity) opened;
            if (intersection) {
                runIntersection(); report.put("passed", true); code = Activity.RESULT_OK; return;
            }
            if (candidate) {
                runCandidate(); report.put("passed", true); code = Activity.RESULT_OK; return;
            }
            waitForIdleSync(); pause(500);
            require(read(() -> activity.animated.hardware && activity.root.sibling.hardware), "必须实际使用硬件 Canvas");
            long visible = count(); pause(350);
            require(count() > visible + 3, "前台 draw-driven 动画应持续运行");

            long regularStatic = readLong(() -> activity.stable.draws);
            ui(() -> activity.gate.setVisibility(View.INVISIBLE)); pause(180);
            ui(() -> activity.gate.setVisibility(View.VISIBLE)); pause(180);
            long regularStaticDelta = readLong(() -> activity.stable.draws) - regularStatic;
            report.put("visibilityReturnStaticRecords", regularStaticDelta);
            require(regularStaticDelta > 0, "传统 visibility 对照必须实际触发背景子 View 重录");

            ui(() -> { activity.root.parentPulse = true; activity.hide(false); }); pause(160);
            long control = count(); pause(400); long controlDelta = count() - control;
            report.put("alphaOnlyHiddenDraws", controlDelta);
            require(controlDelta > 3, "纯 alpha 对照必须暴露后台动画仍在绘制，不能假通过");
            ui(() -> { activity.show(); activity.root.parentPulse = false; }); pause(160);

            boolean preservesStatic = true;
            for (int variant = 0; variant < 4; variant++) {
                final boolean parentDirty = variant == 3;
                final boolean hooks = variant != 0;
                final boolean clearRoot = variant < 2;
                final String label = new String[] { "minimalEmptyRoot", "safeEmptyRoot", "retainedRootSibling", "retainedRootParent" }[variant];
                ui(() -> {
                    activity.gate.safetyHooks = hooks; activity.gate.clearDisplayListOnHide = clearRoot;
                    activity.stable.phase = label + "-hide";
                });
                long stableBefore = readLong(() -> activity.stable.draws);
                long rootBefore = readLong(() -> activity.gate.draws);
                ui(() -> { activity.root.parentPulse = parentDirty; activity.root.stress = false; activity.hide(true); });
                pause(180); long before = count(); long sibling = readLong(() -> activity.root.sibling.draws);
                pause(500); long after = count();
                JSONObject phase = new JSONObject();
                phase.put("hiddenAnimationDraws", after - before);
                long hiddenStatic = readLong(() -> activity.stable.draws);
                phase.put("hideStaticRecords", hiddenStatic - stableBefore);
                phase.put("hiddenRootDraws", readLong(() -> activity.gate.draws) - rootBefore);
                phase.put("nativeVisibility", readLong(() -> activity.gate.getVisibility()));
                phase.put("inputFocused", read(() -> activity.input.hasFocus()));
                report.put(label, phase);
                require(after == before, "隐藏根不能因为活跃 sibling/parent 的 displaylist 更新而继续绘制后代");
                require(readLong(() -> activity.root.sibling.draws) > sibling + 5, "对照 sibling 必须持续绘制");
                ui(() -> { activity.stable.phase = label + "-show"; activity.show(); }); pause(180); require(count() > after + 3, "恢复后动画必须继续");
                long staticDelta = readLong(() -> activity.stable.draws) - stableBefore;
                phase.put("showStaticRecords", readLong(() -> activity.stable.draws) - hiddenStatic);
                phase.put("roundTripStaticRecords", staticDelta);
                if (!clearRoot && staticDelta != 0) preservesStatic = false;
            }

            ui(() -> {
                activity.stable.phase = "stress"; activity.gate.safetyHooks = true;
                activity.input.setFocusable(true); activity.input.setFocusableInTouchMode(true);
                activity.input.requestFocus(); activity.hide(true); activity.root.stress = true;
            });
            pause(180); long stressBefore = count(); long callbacks = readLong(() -> activity.animated.animationCallbacks);
            long dispatches = readLong(() -> activity.gate.blockedDispatches);
            pause(650); long stressAfter = count();
            report.put("hiddenLayoutStyleLateImageDraws", stressAfter - stressBefore);
            report.put("hiddenLayoutStyleLateImageCallbacks", readLong(() -> activity.animated.animationCallbacks) - callbacks);
            long skipDraws = readLong(() -> activity.gate.blockedDispatches) - dispatches;
            report.put("hiddenSkipDrawDispatches", skipDraws);
            require(stressAfter == stressBefore, "隐藏根 layout/style/迟到图更新不能重新激活动画");
            require(skipDraws > 0, "必须真实进入无背景 SKIP_DRAW 分支，不接受只设置 willNotDraw 的假覆盖");
            require(!read(() -> activity.input.hasFocus()), "隐藏时清理输入焦点");
            require(!read(() -> activity.input.requestFocus()), "隐藏期间不能重新抢焦点");
            require(readLong(() -> activity.gate.getImportantForAccessibility()) == View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS,
                "原生屏阅必须屏蔽整棵隐藏后代");
            require(readLong(() -> activity.animated.attaches) == 1 && readLong(() -> activity.animated.detaches) == 0,
                "隐藏不能 detach/reparent 列表或子 View");
            boolean acceptsTouch = read(() -> {
                MotionEvent event = MotionEvent.obtain(0, 1, MotionEvent.ACTION_DOWN, 20, 20, 0);
                try { return activity.gate.dispatchTouchEvent(event); }
                finally { event.recycle(); }
            });
            require(!acceptsTouch, "隐藏容器不能接收触摸");
            ui(() -> {
                activity.root.stress = false; activity.gate.setWillNotDraw(false);
                activity.gate.setBackgroundColor(android.graphics.Color.WHITE); activity.show();
            }); pause(300);
            require(count() > stressAfter + 3, "迟到图和动画恢复");
            require(read(() -> activity.animated.drawnPayloadVersion == activity.animated.payloadVersion), "恢复后不能显示隐藏前旧图");
            require(read(() -> activity.input.requestFocus()), "恢复后焦点能力恢复");
            report.put("blockedInvalidations", readLong(() -> activity.gate.blockedInvalidations));
            report.put("blockedDraws", readLong(() -> activity.gate.blockedDraws));
            report.put("blockedDispatches", readLong(() -> activity.gate.blockedDispatches));
            report.put("frames", readLong(() -> activity.root.frames));
            report.put("sdk", Build.VERSION.SDK_INT);
            ArrayList<String> events = new ArrayList<>(); ui(() -> events.addAll(activity.stable.events));
            report.put("staticEvents", new JSONArray(events));
            require(preservesStatic, "已去除初始输入焦点与额外空根重录，仍未观察到静态displaylist保留收益；否决接入生产");
            report.put("passed", true); code = Activity.RESULT_OK;
        } catch (Throwable failure) {
            try { report.put("passed", false); report.put("failure", failure.toString()); } catch (Exception ignored) { }
            if (activity != null) {
                ArrayList<String> events = new ArrayList<>(); ui(() -> events.addAll(activity.stable.events));
                try { report.put("staticEvents", new JSONArray(events)); } catch (Exception ignored) { }
            }
            result.putString("stack", android.util.Log.getStackTraceString(failure));
        } finally {
            if (activity != null) runOnMainSync(() -> activity.finish());
            result.putString("stream", "\nMizar route surface audit: " + report + "\n");
            result.putString("mizarAudit", report.toString()); finish(code, result);
        }
    }
    private long count() { return readLong(() -> activity.animated.animationDraws); }
    private void runCandidate() throws Exception {
        ui(() -> activity.mountCandidate()); pause(400);
        RouteSurfaceCandidateScene scene = activity.candidate;
        require(read(() -> scene.animated.hardware), "生产候选须在真实硬件Canvas上运行");
        ui(() -> {
            setSdkAlpha(scene.sdkUI, .7f);
            scene.sdkUI.setVisibility(com.lynx.tasm.behavior.StyleConstants.VISIBILITY_HIDDEN);
        });
        require(read(() -> scene.sdkView.isPaintRetained() && !scene.sdkUI.getVisibility()), "实际SDK CSS隐藏路径进入保留且逻辑不可见");
        ui(() -> setSdkAlpha(scene.sdkUI, 0f));
        require(read(() -> scene.sdkUI.getAlpha() == 0f && scene.sdkView.getAlpha() == 0f), "实际SDK setter保留零目标");
        ui(() -> scene.sdkUI.setVisibility(com.lynx.tasm.behavior.StyleConstants.VISIBILITY_VISIBLE));
        require(read(() -> scene.sdkView.getAlpha() == 0f), "SDK省略物理零写入后恢复不可闪回旧alpha");
        ui(() -> {
            setSdkAlpha(scene.sdkUI, .6f);
            scene.sdkUI.setVisibility(com.lynx.tasm.behavior.StyleConstants.VISIBILITY_HIDDEN);
            setSdkAlpha(scene.sdkUI, .25f);
            scene.sdkUI.setVisibility(com.lynx.tasm.behavior.StyleConstants.VISIBILITY_VISIBLE);
        });
        require(read(() -> scene.sdkView.getAlpha() == .25f), "实际SDK非零目标恢复不变");
        report.put("candidateSdkSetterZeroAlpha", true);
        long staticBefore = readLong(() -> scene.stable.draws);
        ui(() -> { scene.gate.setVisibility(View.INVISIBLE); scene.hammerRoot = true; scene.gate.setAlpha(.42f); });
        require(read(() -> scene.gate.isPaintRetained()), "设备、普通树和无输入焦点满足门禁条件");
        require(readLong(() -> scene.gate.requestedVisibility()) == View.INVISIBLE, "逻辑visibility仍隐藏");
        require(readLong(() -> scene.gate.getVisibility()) == View.VISIBLE && read(() -> scene.gate.getAlpha() == 0f), "只保留物理显示列表，不显示页面");
        pause(180); long before = readLong(() -> scene.animated.animationDraws);
        pause(600); long hidden = readLong(() -> scene.animated.animationDraws) - before;
        report.put("candidateRootInvalidationHiddenDraws", hidden);
        require(hidden == 0, "真实容器根频繁invalidate与晚到图不能重启隐藏动画");
        ui(() -> { scene.hammerRoot = false; scene.gate.setVisibility(View.VISIBLE); }); pause(220);
        require(read(() -> scene.gate.getAlpha() == .42f), "恢复最后CSS alpha目标，不抢渐变动画");
        long staticReturn = readLong(() -> scene.stable.draws) - staticBefore;
        report.put("candidateRootInvalidationStaticReturnRecords", staticReturn);
        require(staticReturn == 0, "真实候选不能因afterPropsUpdated式invalidate丢静态卡片displaylist");
        require(read(() -> scene.animated.drawnPayloadVersion == scene.animated.payloadVersion), "恢复必须绘制隐藏期间的新图");
        require(readLong(() -> scene.animated.animationDraws) > before + 3, "恢复动画继续");

        ui(() -> { scene.gate.setAlpha(.8f); scene.gate.setVisibility(View.INVISIBLE); scene.logicalSafe = false; scene.gate.invalidate(); });
        require(readLong(() -> scene.gate.getVisibility()) == View.INVISIBLE && read(() -> !scene.gate.isPaintRetained()), "逻辑树变为不安全时即时回退");
        ui(() -> { scene.logicalSafe = true; scene.gate.setVisibility(View.INVISIBLE); });
        require(read(() -> !scene.gate.isPaintRetained()), "同一隐藏周期不能重新开启已撤回策略");
        ui(() -> scene.gate.setVisibility(View.VISIBLE)); pause(100);
        require(read(() -> scene.gate.getAlpha() == .8f), "回退同样恢复alpha目标");

        ui(() -> {
            android.widget.EditText input = new android.widget.EditText(activity);
            scene.content.addView(input, new android.widget.FrameLayout.LayoutParams(180, 80)); input.requestFocus();
            scene.gate.setVisibility(View.INVISIBLE);
        }); pause(100);
        require(readLong(() -> scene.gate.getVisibility()) == View.INVISIBLE && read(() -> !scene.gate.isPaintRetained()), "输入树/焦点走原生visibility");
        ui(() -> { scene.gate.setVisibility(View.VISIBLE); scene.content.removeViewAt(scene.content.getChildCount() - 1); scene.root.requestFocus(); }); pause(120);

        ui(() -> { scene.gate.setVisibility(View.INVISIBLE); scene.content.addView(new android.view.TextureView(activity), new android.widget.FrameLayout.LayoutParams(40, 40)); }); pause(160);
        require(readLong(() -> scene.gate.getVisibility()) == View.INVISIBLE && read(() -> !scene.gate.isPaintRetained()), "迟到独立媒体纹理必须回退，不能藏在alpha根中");
        ui(() -> { scene.gate.setVisibility(View.VISIBLE); scene.content.removeViewAt(scene.content.getChildCount() - 1); }); pause(120);
        RouteSurfaceCandidateScene.LateChildren[] holder = new RouteSurfaceCandidateScene.LateChildren[1];
        ui(() -> { holder[0] = new RouteSurfaceCandidateScene.LateChildren(activity); scene.content.addView(holder[0], new android.widget.FrameLayout.LayoutParams(40, 40)); }); pause(100);
        RouteSurfaceCandidateScene.LateChildren deep = holder[0];
        ui(() -> {
            scene.gate.setVisibility(View.INVISIBLE);
            deep.addWithoutLayout(new android.view.TextureView(activity));
            scene.gate.onDescendantInvalidated(scene.content, deep);
        });
        require(readLong(() -> scene.gate.getVisibility()) == View.INVISIBLE && read(() -> !scene.gate.isPaintRetained()),
            "深层无layout插入媒体后首次普通Group invalidate就必须回退");
        ui(() -> { scene.gate.setVisibility(View.VISIBLE); scene.content.removeView(deep); }); pause(120);
        ui(() -> {
            scene.gate.setVisibility(View.INVISIBLE);
            android.widget.FrameLayout.LayoutParams resized = new android.widget.FrameLayout.LayoutParams(-1, scene.gate.getHeight() - 20);
            scene.gate.setLayoutParams(resized);
        }); pause(150);
        require(readLong(() -> scene.gate.getVisibility()) == View.INVISIBLE && read(() -> !scene.gate.isPaintRetained()), "根尺寸变化走旧显隐且保留布局更新");
        ui(() -> { scene.gate.setVisibility(View.VISIBLE); scene.gate.dispose(); scene.gate.setVisibility(View.INVISIBLE); });
        require(read(() -> !scene.gate.isPaintRetained()), "销毁后不重新创建保留状态");
        report.put("candidateFallbackChecks", "logical-tree-invalidate,input,late-texture,deep-no-layout-texture,size,dispose");
        report.put("candidateAccessibilityBoundary", "source-policy-only; device settings unchanged");
    }
    private void runIntersection() throws Exception {
        require(intersectionBundle != null, "必须传 -e intersectionBundle <App可读的私有测试bundle绝对路径>");
        Exception[] failure = new Exception[1];
        ui(() -> { try { activity.mountIntersection(intersectionBundle); } catch (Exception error) { failure[0] = error; } });
        if (failure[0] != null) throw failure[0];
        JSONArray stages = new JSONArray(); report.put("intersectionStages", stages);
        // 零尺寸节点可以尚未收到真实 layout ACK，此时应无观察者；正尺寸后的
        // stage 1 仍严格要求一个观察者并收到可见事件，不把缺失 ACK 当作成功。
        JSONObject initial = waitIntersection(0, value -> value.optBoolean("loaded") && value.optJSONObject("js") != null
            && value.optInt("imageActiveIdentity") != 0 && value.optInt("observers", -1) >= 0
            && value.optInt("observers") <= 1);
        stages.put(initial);
        require(initial.getBoolean("newIntersection"), "真实bundle必须启用SDK新的intersection路径");
        require(!initial.getBoolean("imageFlatten"), "被观察image必须始终是同一个非flatten UIImage");
        require(initial.getInt("imageHeight") == 0 && positive(initial) == 0, "初始零尺寸不误触发可见准入");
        int identity = initial.getInt("imageActiveIdentity");
        int[] previousPositive = { positive(initial) };
        for (int stage = 1; stage <= 9; stage++) {
            final int current = stage;
            final int oldPositive = previousPositive[0];
            ui(() -> activity.intersection.stage(current));
            JSONObject state = waitIntersection(stage, value -> {
                if (value.optJSONObject("js") == null || value.optJSONObject("js").optInt("stage", -1) != current) return false;
                int observers = value.optInt("observers", -1);
                if (current == 2 || current == 4 || current == 9) return observers == 0;
                if (current == 6) return observers == 0 && !value.optBoolean("imageInActiveTree");
                if (current == 7) return observers == 1 && value.optInt("imageActiveIdentity") != 0;
                return observers == 1 && positive(value) > oldPositive;
            });
            stages.put(state);
            require(state.optString("error").isEmpty(), "真实Lynx fixture不能带SDK错误通过");
            require(state.getInt("exposureTargets") == 0, "attached observer不应同时残留exposure观察者");
            if (stage <= 5) require(state.getInt("imageActiveIdentity") == identity && !state.getBoolean("imageFlatten"),
                "观察、退订、换src与隐藏恢复不能重建UIImage");
            if (stage == 7) require(state.getInt("imageActiveIdentity") != identity && positive(state) == oldPositive,
                "新屏外image不能在真正进入视口前触发准入");
            previousPositive[0] = positive(state);
        }
        report.put("intersectionBoundary", "real SDK attached observers + zero-size, source change, hide/show, unmount, offscreen admission");
    }
    private static void setSdkAlpha(MizarRouteSurfaceUI ui, float alpha) {
        com.lynx.react.bridge.JavaOnlyMap props = new com.lynx.react.bridge.JavaOnlyMap(); props.putDouble("opacity", alpha);
        new MizarRouteSurfaceUI$$PropsSetter().setProperty(ui, "opacity", new com.lynx.tasm.behavior.StylesDiffMap(props));
    }
    private JSONObject waitIntersection(int stage, SnapshotCheck condition) throws Exception {
        long deadline = SystemClock.uptimeMillis() + 4000;
        JSONObject latest;
        do {
            final JSONObject[] result = new JSONObject[1]; final Exception[] failure = new Exception[1];
            ui(() -> { try { result[0] = activity.intersection.snapshot(); } catch (Exception error) { failure[0] = error; } });
            if (failure[0] != null) throw failure[0]; latest = result[0];
            if (condition.get(latest)) return latest;
            SystemClock.sleep(80);
        } while (SystemClock.uptimeMillis() < deadline);
        throw new AssertionError("intersection阶段 " + stage + " 超时: " + latest);
    }
    private static int positive(JSONObject value) { return value.optJSONObject("js") == null ? 0 : value.optJSONObject("js").optInt("positive"); }
    private interface SnapshotCheck { boolean get(JSONObject value); }
    private void ui(Runnable task) { runOnMainSync(task); }
    private void pause(long ms) { SystemClock.sleep(ms); waitForIdleSync(); }
    private boolean read(Check task) { final boolean[] value = new boolean[1]; ui(() -> value[0] = task.get()); return value[0]; }
    private long readLong(Count task) { final long[] value = new long[1]; ui(() -> value[0] = task.get()); return value[0]; }
    private static void require(boolean pass, String message) { if (!pass) throw new AssertionError(message); }
    private interface Check { boolean get(); }
    private interface Count { long get(); }
}
