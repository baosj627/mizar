package org.mizar.playground;

import java.util.LinkedHashSet;

/** Bounded duplicate history, not a lifetime request quota for continuous frame sampling. */
final class CameraRequestHistory {
    private final LinkedHashSet<String> recent=new LinkedHashSet<>();
    boolean add(String id){if(recent.contains(id))return false;if(recent.size()>=1024)recent.remove(recent.iterator().next());recent.add(id);return true;}
}
