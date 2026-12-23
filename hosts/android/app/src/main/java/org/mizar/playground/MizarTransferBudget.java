package org.mizar.playground;
import java.util.HashSet;
import java.util.Set;
/** One runtime's old transfers and conditional-download attempts share actual I/O slots. */
final class MizarTransferBudget {
    private final Set<String> active=new HashSet<>();
    synchronized boolean acquire(String key){if(active.size()>=4||active.contains(key))return false;active.add(key);return true;}
    synchronized void release(String key){active.remove(key);}
}
