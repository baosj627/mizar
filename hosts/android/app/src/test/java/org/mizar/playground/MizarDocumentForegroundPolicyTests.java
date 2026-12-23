package org.mizar.playground;
/** Runs production Java policy; OS foreground facts still need device validation. */
public final class MizarDocumentForegroundPolicyTests {
  public static void main(String[] args){
    for(String action:new String[]{"chooseFileAccess","exportManagedFile","importFileAccess"}){
      if(MizarDocumentAccess.canBegin(action,false))throw new AssertionError("Background must not start "+action);
      if(!MizarDocumentAccess.canBegin(action,true))throw new AssertionError("Foreground policy incorrectly refused "+action);
    }
    for(String action:new String[]{"cancelFileAccess","releaseFileAccess","listFileAccess"})
      if(!MizarDocumentAccess.canBegin(action,false))throw new AssertionError("Cleanup is not a foreground UI start: "+action);
    System.out.println("Document foreground policy: 9 branches passed; production Java policy, not device lifecycle proof");
  }
}
