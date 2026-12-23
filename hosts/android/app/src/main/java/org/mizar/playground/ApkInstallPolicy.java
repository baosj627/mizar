// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarAppUpgradeInstaller: package/version/signature and explicit installer checks.
// Mizar modifications: no downloader or business configuration; exact/forward-only signer policy,
// strict owned-file payloads, isolated staging, cancellation and real OS handoff ownership.
package org.mizar.playground;

import java.util.*;

/** Actual Android package facts enter this production policy through immutable snapshots. */
final class ApkInstallPolicy {
    static final long MAX_BYTES = 256L * 1024 * 1024;
    static final Set<String> OPERATIONS = Collections.unmodifiableSet(new HashSet<>(Arrays.asList(
            "getAppInstallCapabilities", "verifyAppPackage", "installAppPackage", "cancelAppInstall", "openAppInstallSettings")));
    static final class Failure extends Exception {
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }
    static final class Arguments {
        final String requestId, fileId, sha256;
        final long timeout;
        Arguments(String requestId, String fileId, String sha256, long timeout) {
            this.requestId=requestId; this.fileId=fileId; this.sha256=sha256; this.timeout=timeout;
        }
    }
    static Arguments arguments(String action, Map<String,Object> args) throws Failure {
        if (args==null || !OPERATIONS.contains(action)) throw invalid();
        Set<String> keys = new HashSet<>();
        if ("verifyAppPackage".equals(action) || "installAppPackage".equals(action))
            keys.addAll(Arrays.asList("requestId","fileId","sha256","timeout"));
        else if ("cancelAppInstall".equals(action)) keys.add("requestId");
        if (!keys.containsAll(args.keySet())) throw invalid();
        if (keys.isEmpty()) return new Arguments(null,null,null,0);
        String request=identifier(args.get("requestId"));
        if ("cancelAppInstall".equals(action)) return new Arguments(request,null,null,0);
        String file=identifier(args.get("fileId"));
        Object value=args.get("timeout");
        if (!(value instanceof Number)) throw invalid();
        double milliseconds=((Number)value).doubleValue();
        if (Double.isNaN(milliseconds) || Double.isInfinite(milliseconds) || milliseconds!=Math.floor(milliseconds) || milliseconds<1 || milliseconds>600000) throw invalid();
        String hash=null;
        if (args.containsKey("sha256")) {
            if (!(args.get("sha256") instanceof String) || !((String)args.get("sha256")).matches("[a-fA-F0-9]{64}")) throw invalid();
            hash=((String)args.get("sha256")).toLowerCase(Locale.US);
        }
        return new Arguments(request,file,hash,(long)milliseconds);
    }
    private static String identifier(Object value) throws Failure {
        if (!(value instanceof String) || !((String)value).matches("[A-Za-z0-9_.:-]{1,256}")) throw invalid();
        return (String)value;
    }
    private static Failure invalid() { return new Failure("INVALID_ARGUMENT","Invalid APK installation arguments."); }
    static void size(long bytes) throws Failure {
        if (bytes<=0) throw new Failure("INVALID_ARGUMENT","APK input is empty.");
        if (bytes>MAX_BYTES) throw new Failure("RESOURCE_EXHAUSTED","APK exceeds its byte budget.");
    }
    static final class Identity {
        final String packageId, versionName;
        final long versionCode;
        final Set<String> signers;
        final List<String> lineage;
        final boolean multiple;
        Identity(String packageId, String versionName, long versionCode, Collection<String> signers, List<String> lineage, boolean multiple) throws Failure {
            if (packageId==null || packageId.isEmpty() || versionCode<0 || signers==null || signers.isEmpty()) throw invalidPackage();
            LinkedHashSet<String> actual=new LinkedHashSet<>(signers);
            if (actual.size()!=signers.size() || multiple!=(actual.size()>1)) throw invalidPackage();
            for(String cert:actual) if(cert==null || !cert.matches("[a-f0-9]{64}")) throw invalidPackage();
            List<String> history=lineage==null?Collections.emptyList():new ArrayList<>(lineage);
            if (multiple && !history.isEmpty()) throw invalidPackage();
            if (!multiple) {
                if (history.isEmpty() || !actual.contains(history.get(history.size()-1)) || new HashSet<>(history).size()!=history.size()) throw invalidPackage();
                for(String cert:history) if(cert==null || !cert.matches("[a-f0-9]{64}")) throw invalidPackage();
            }
            this.packageId=packageId; this.versionName=versionName; this.versionCode=versionCode;
            this.signers=Collections.unmodifiableSet(actual); this.lineage=Collections.unmodifiableList(history); this.multiple=multiple;
        }
    }
    static String validate(Identity current, Identity candidate) throws Failure {
        if(current==null || candidate==null || !current.packageId.equals(candidate.packageId)) throw invalidPackage();
        if(candidate.versionCode<=current.versionCode) throw new Failure("INVALID_ARGUMENT","APK must have a higher installed application version code.");
        // APK identity is the complete signer set. A shared signer/ancestor is not sufficient.
        if(current.signers.equals(candidate.signers)) return "exact";
        if(current.multiple || candidate.multiple || candidate.lineage.size()<=current.lineage.size()) throw signerFailure();
        for(int i=0;i<current.lineage.size();i++) if(!current.lineage.get(i).equals(candidate.lineage.get(i))) throw signerFailure();
        // Only a platform-verified, chronological extension is accepted. Never rotate backward or sideways.
        return "forward-lineage";
    }
    private static Failure signerFailure() { return new Failure("INVALID_ARGUMENT","APK signer identity or forward signing lineage does not match this application."); }
    static Failure invalidPackage() { return new Failure("INVALID_ARGUMENT","APK is not a valid standalone package for this application."); }
    static Map<String,Object> result(Identity candidate,long bytes,String sha,String policy) {
        Map<String,Object> data=new LinkedHashMap<>(); data.put("packageId",candidate.packageId);
        data.put("versionName",candidate.versionName); data.put("versionCode",Long.toString(candidate.versionCode));
        data.put("size",bytes); data.put("sha256",sha); data.put("signerPolicy",policy); return data;
    }
}
