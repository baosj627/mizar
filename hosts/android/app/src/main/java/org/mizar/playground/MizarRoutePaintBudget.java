package org.mizar.playground;

/** 在入队之前拒绝超大子树；处理数量和队列内存使用同一个上限。 */
final class MizarRoutePaintBudget {
    static final int MAX_NODES = 512;
    static boolean mayEnqueue(int visited, int queued, int children) {
        if (visited < 0 || visited > MAX_NODES || queued < 0 || queued > MAX_NODES - visited || children < 0) return false;
        return children <= MAX_NODES - visited - queued;
    }
    private MizarRoutePaintBudget() { }
}
