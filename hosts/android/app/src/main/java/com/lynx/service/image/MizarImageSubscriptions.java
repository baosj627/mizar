package com.lynx.service.image;

import com.facebook.datasource.DataSource;
import com.facebook.datasource.DataSubscriber;
import java.lang.ref.ReferenceQueue;
import java.lang.ref.WeakReference;
import java.util.HashMap;
import java.util.concurrent.Executor;

/** Only in-flight display requests. Neither the request nor its listener graph is rooted here. */
final class MizarImageSubscriptions {
  // Lynx passes the same instance on release; equals() would merge different views of one URL.
  static final class Ticket extends WeakReference<Object> {
    private final int hash;
    private WeakReference<DataSource<?>> source;

    private Ticket(Object request, ReferenceQueue<Object> queue) {
      super(request, queue);
      hash = System.identityHashCode(request);
    }

    @Override public int hashCode() { return hash; }

    @Override public boolean equals(Object other) {
      if (this == other) return true;
      Object request = get();
      return request != null && other instanceof Ticket && request == ((Ticket) other).get();
    }
  }

  private final ReferenceQueue<Object> retired = new ReferenceQueue<>();
  private final HashMap<Ticket, Ticket> active = new HashMap<>();

  private void reap() {
    Object key;
    while ((key = retired.poll()) != null) active.remove(key);
  }

  Ticket begin(Object request) {
    Ticket ticket = new Ticket(request, retired);
    Ticket previous;
    synchronized (this) {
      reap();
      previous = active.remove(ticket);
      active.put(ticket, ticket);
    }
    close(previous);
    return ticket;
  }

  private synchronized boolean attach(Ticket ticket, DataSource<?> source) {
    if (active.get(ticket) != ticket) return false;
    ticket.source = new WeakReference<>(source);
    return true;
  }

  synchronized boolean accept(Ticket ticket, boolean terminal) {
    if (active.get(ticket) != ticket) return false;
    if (terminal) active.remove(ticket);
    return true;
  }

  interface Result<T> {
    void deliver(DataSource<T> source);
  }

  <T> void subscribe(Ticket ticket, DataSource<T> source, Executor executor,
      Result<T> success, Result<T> failure) {
    // subscribe can deliver a memory hit inline, or do nothing for an already closed source.
    if (!attach(ticket, source)) {
      source.close();
      return;
    }
    try {
      source.subscribe(new DataSubscriber<T>() {
        @Override public void onNewResult(DataSource<T> current) {
          // A queued intermediate result can run after a terminal failure on the UI executor.
          if (current.hasFailed()) {
            onFailure(current);
            return;
          }
          boolean terminal = current.isFinished();
          if (!accept(ticket, terminal)) return;
          try {
            if (!current.isClosed()) success.deliver(current);
          } catch (RuntimeException | Error error) {
            if (!terminal && accept(ticket, true)) current.close();
            throw error;
          } finally {
            if (terminal) current.close();
          }
        }

        @Override public void onFailure(DataSource<T> current) {
          if (!accept(ticket, true)) return;
          try {
            if (!current.isClosed()) failure.deliver(current);
          } finally {
            current.close();
          }
        }

        @Override public void onCancellation(DataSource<T> current) { accept(ticket, true); }
        @Override public void onProgressUpdate(DataSource<T> current) {}
      }, executor);
      if (source.isClosed()) accept(ticket, true);
    } catch (RuntimeException | Error error) {
      if (accept(ticket, true)) source.close();
      throw error;
    }
  }

  void release(Object request) {
    Ticket ticket;
    synchronized (this) {
      reap();
      ticket = active.remove(new Ticket(request, null));
    }
    close(ticket);
  }

  // close() may synchronously invoke onCancellation. Never call it while holding the map lock.
  private static void close(Ticket ticket) {
    if (ticket == null || ticket.source == null) return;
    DataSource<?> source = ticket.source.get();
    if (source != null) source.close();
  }
}
