package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;
import java.util.*;

/** Production command/geometry/state helpers with only actual camera, encoder and SDK ports modeled. */
public class CameraExtensionsTest {
    private static Map<String,Object> base(){return new HashMap<>(Map.of("viewId","v","sessionId","s","requestId","r","timeout",10000));}
    private static void invalid(String action,Map<String,Object> args)throws Exception{try{MizarCameraEngine.arguments(action,args);fail();}catch(CameraPreviewPolicy.Failure error){assertEquals("INVALID_ARGUMENT",error.code);}}
    @Test public void inactiveControlsAreTheOnlyExtensionAllowedWithoutAStartedSession()throws Exception{
        Map<String,Object> args=base();args.remove("sessionId");assertNull(MizarCameraEngine.arguments("getCameraControls",args).sessionId);
        for(String action:MizarCameraEngine.OPERATIONS)if(!"getCameraControls".equals(action))invalid(action,args);
        args=base();args.put("unexpected",true);invalid("getCameraControls",args);
    }
    @Test public void strictControlsRejectCoercionNullUnknownAndUnboundedNumbers()throws Exception{
        for(Object zoom:Arrays.asList("2",0,-1,1001,Double.NaN,Double.POSITIVE_INFINITY)){Map<String,Object>args=base();args.put("zoom",zoom);invalid("setCameraZoom",args);}
        Map<String,Object>args=base();args.put("zoom",null);invalid("setCameraZoom",args);args.put("zoom",1.25);assertEquals(1.25,MizarCameraEngine.arguments("setCameraZoom",args).number("zoom"),0);
        args=base();args.put("x",1);args.put("y",0);MizarCameraEngine.arguments("focusCamera",args);args.put("y",1.1);invalid("focusCamera",args);
        args=base();args.put("devicePosition","front");MizarCameraEngine.arguments("switchCameraPreview",args);args.put("devicePosition",true);invalid("switchCameraPreview",args);
        args=base();args.put("mode","torch");MizarCameraEngine.arguments("setCameraFlash",args);args.put("mode","always");invalid("setCameraFlash",args);
    }
    @Test public void recorderDurationAndFrameQualityAreExplicitBoundedIntegers()throws Exception{
        Map<String,Object>args=base();args.put("maxDuration",3);assertEquals(3,MizarCameraEngine.arguments("startCameraRecording",args).integer("maxDuration"));
        for(Object duration:Arrays.asList(2,61,3.5,"10")){args.put("maxDuration",duration);invalid("startCameraRecording",args);}args.put("maxDuration",null);invalid("startCameraRecording",args);
        args=base();args.put("maxWidth",640);args.put("maxHeight",1024);args.put("quality",100);MizarCameraEngine.arguments("sampleCameraFrame",args);
        args.put("quality",0);invalid("sampleCameraFrame",args);args.put("quality",50);args.put("maxWidth",1025);invalid("sampleCameraFrame",args);
    }
    @Test public void frameSizeUsesActualAspectRatioNeverUpscalesAndStaysWithinRequestedBudget()throws Exception{
        assertArrayEquals(new int[]{640,360},MizarCameraEngine.frameSize(1920,1080,640,640));
        assertArrayEquals(new int[]{10,20},MizarCameraEngine.frameSize(10,20,640,640));
        int[] square=MizarCameraEngine.frameSize(4000,4000,1024,1024);assertTrue((long)square[0]*square[1]<=1048576);
        try{MizarCameraEngine.frameSize(8193,1,640,640);fail();}catch(CameraPreviewPolicy.Failure error){assertEquals("RESOURCE_EXHAUSTED",error.code);}
    }
    @Test public void switchRetainsProcessOwnershipThroughOldCameraClosedAndNewStreaming(){
        CameraResourceGate gate=new CameraResourceGate();CameraPreviewState state=new CameraPreviewState("s");gate.acquire(state);state.cameraBound();state.previewReady();state.workStarted();
        assertTrue(state.beginRebind());state.cameraClosed();assertFalse(gate.acquire(new Object()));assertFalse(state.beginPhoto());
        state.cameraBound();assertTrue(state.previewReady());state.workFinished();assertTrue(state.live());assertTrue(gate.owns(state));
        state.stop();state.cameraClosed();assertTrue(state.settled(false,false));gate.release(state);
    }
    @Test public void stoppedFrameEncodingOrMeteringStillHoldsTheOwnerUntilItsActualCallback(){
        CameraPreviewState state=new CameraPreviewState("s");state.cameraBound();state.previewReady();state.workStarted();state.stop();state.cameraClosed();
        assertFalse(state.settled(false,false));state.workFinished();assertTrue(state.settled(false,false));
        try{state.workFinished();fail();}catch(IllegalStateException expected){}
    }
    @Test public void continuousSamplingIsNotStoppedByALifetime1024RequestQuota(){
        CameraRequestHistory history=new CameraRequestHistory();for(int i=0;i<5000;i++)assertTrue(history.add("frame-"+i));
        assertFalse(history.add("frame-4999"));assertTrue(history.add("frame-0"));
    }
    @Test public void recordingStopIsNotFinalizeAndFinalizeIsNotMetadataCompletion(){
        CaptureVideoState video=new CaptureVideoState();CameraPreviewState preview=new CameraPreviewState("s");preview.cameraBound();preview.previewReady();assertTrue(preview.beginRebind());preview.cameraClosed();preview.cameraBound();preview.previewReady();
        assertTrue(video.begin());preview.recordingStarted();assertEquals("recording",preview.phase());preview.stop();video.cancel();preview.cameraClosed();assertTrue(video.pending());
        assertTrue(video.beginFinalize());assertTrue(video.pending());assertFalse(video.canRegister());video.finishMetadata();assertFalse(video.pending());assertTrue(preview.settled(false,false));
    }
    @Test public void microphoneLogicalDenialOrCancelNeverBecomesSilentRecording(){
        CapturePermissionLease permissions=new CapturePermissionLease();int[] recorderStarts={0};boolean[] live={true};
        CapturePermissionLease.Request request=permissions.begin(new BridgeResult.Once(value->{if(live[0]&&!value.containsKey("error")&&"granted".equals(((Map<?,?>)value.get("data")).get("status")))recorderStarts[0]++;}),()->{});
        assertTrue(request.claimOs());live[0]=false;request.cancel();assertTrue(permissions.pending());request.nativeResult(BridgeResult.success(Map.of("status","granted")));assertEquals(0,recorderStarts[0]);assertFalse(permissions.pending());
    }
    @Test public void facePolicyValidatesRealSourceAndRetainsOrientedFullGeometryBudget()throws Exception{
        FaceDetectionPolicy.source(50L*1024*1024,6000,4000);assertEquals(16,FaceDetectionPolicy.sample(6000,4000));
        try{FaceDetectionPolicy.source(50L*1024*1024+1,6000,4000);fail();}catch(CameraPreviewPolicy.Failure error){assertEquals("RESOURCE_EXHAUSTED",error.code);}
        Map<String,Object>args=new HashMap<>(Map.of("requestId","r","fileId","f","timeout",30000,"maxFaces",32));assertEquals(32,FaceDetectionPolicy.arguments("detectFaces",args).maxFaces);
        args.put("maxFaces",33);try{FaceDetectionPolicy.arguments("detectFaces",args);fail();}catch(CameraPreviewPolicy.Failure expected){}
        args=Map.of("requestId","r");assertNull(FaceDetectionPolicy.arguments("cancelFaceDetection",args).fileId);
    }
    @Test public void actualFaceGeometryClipsTheImageBoundaryButDoesNotInventConfidenceOrPose()throws Exception{
        Map<String,Object>box=FaceDetectionPolicy.box(-10,10,50,110,100,100);assertEquals(0d,(Double)box.get("x"),0);assertEquals(.5d,(Double)box.get("width"),0);assertEquals(.9d,(Double)box.get("height"),.00001);
        assertNull(FaceDetectionPolicy.box(200,10,220,50,100,100));assertFalse(box.containsKey("pose"));assertFalse(box.containsKey("confidence"));
        try{FaceDetectionPolicy.unit(Double.NaN);fail();}catch(CameraPreviewPolicy.Failure error){assertEquals("MEDIA_ERROR",error.code);}
    }
    @Test public void faceCancellationCannotReleaseAStillRunningSdkOrItsInputLease(){
        FaceDetectionLease lease=new FaceDetectionLease();Object job=new Object(),other=new Object();int[] fileReleases={0};assertTrue(lease.acquire(job));
        // Caller timeout is only logical. The actual engine/decoder/file finally has not run.
        assertFalse(lease.finish(job,false));assertFalse(lease.acquire(other));assertTrue(lease.owns(job));assertEquals(0,fileReleases[0]);
        if(lease.finish(job,true))fileReleases[0]++;assertEquals(1,fileReleases[0]);assertTrue(lease.acquire(other));assertFalse(lease.finish(job,true));lease.finish(other,true);
    }
    @Test public void faceSdkCleanupFailureQuarantinesThePhysicalOwnerRatherThanFreeingAnotherTask(){
        FaceDetectionLease lease=new FaceDetectionLease();Object job=new Object();assertTrue(lease.acquire(job));assertFalse(lease.finish(job,false));assertFalse(lease.acquire(new Object()));assertTrue(lease.owns(job));
    }
}
