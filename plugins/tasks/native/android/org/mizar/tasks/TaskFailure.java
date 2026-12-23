package org.mizar.tasks;

/** Safe bridge errors never contain SQL, bound values or operating-system paths. */
public final class TaskFailure extends Exception {
    public final String code;
    public TaskFailure(String code, String message) { super(message); this.code = code; }
    public static TaskFailure invalid() { return new TaskFailure("INVALID_ARGUMENT", "Native task arguments are invalid."); }
    public static TaskFailure storage() { return new TaskFailure("STORAGE_ERROR", "Database operation failed."); }
    public static TaskFailure quota() { return new TaskFailure("RESOURCE_EXHAUSTED", "Native task exceeded its resource limit."); }
}
