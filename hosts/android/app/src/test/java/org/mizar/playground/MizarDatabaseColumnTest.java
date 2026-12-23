package org.mizar.playground;

import android.database.Cursor;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import org.junit.Test;
import org.mizar.tasks.AndroidNativeTasks;
import org.mizar.tasks.TaskFailure;
import static org.junit.Assert.*;

/** Calls the actual production Cursor->SqlValue path; only the SDK Cursor is a port. */
public class MizarDatabaseColumnTest {
    private Object column(double number) throws Exception {
        Cursor cursor = (Cursor)Proxy.newProxyInstance(Cursor.class.getClassLoader(), new Class<?>[]{Cursor.class}, (proxy, method, args) -> {
            if ("getType".equals(method.getName())) return Cursor.FIELD_TYPE_FLOAT;
            if ("getDouble".equals(method.getName())) return number;
            throw new AssertionError("Unexpected cursor method");
        });
        Method method = Class.forName("org.mizar.tasks.AndroidDatabaseBackend").getDeclaredMethod("column", Cursor.class, int.class); method.setAccessible(true);
        try { return method.invoke(null, cursor, 0); }
        catch (InvocationTargetException error) { throw (Exception)error.getCause(); }
    }
    @Test public void unsafeIntegerFloatFailsBeforeTransactionCommit() throws Exception {
        for (double value : new double[]{1e20, -1e20, 9007199254740992D, Double.POSITIVE_INFINITY, Double.NaN}) {
            try { column(value); fail("unsafe database result must fail in native"); }
            catch (TaskFailure expected) { assertEquals("STORAGE_ERROR", expected.code); }
        }
        assertEquals(9007199254740991D, (Double)column(9007199254740991D), 0D);
        assertEquals(0.5D, (Double)column(0.5D), 0D);
    }
}
