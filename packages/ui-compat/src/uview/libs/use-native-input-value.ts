import { nextTick, onMounted, onUnmounted, ref, watch } from '@mizar/vue'
import type { Ref } from '@mizar/vue'

interface NativeInputElement {
    // Lynx input/textarea UI methods: setValue here, focus/blur from UInput's focus prop and expose.
    invoke?(options: {
        method: string
        params: Record<string, unknown>
        success?: () => void
        fail?: () => void
    }): { exec(): unknown }
    // The Web build gives the ref a DOM input/textarea instead of a Lynx element.
    value?: string
    focus?(): void
    blur?(): void
}

/** Harmony reports a setValue on a node the main thread has not built yet through `fail`; retry with backoff. */
const NATIVE_RETRY_DELAYS = [16, 50, 100, 200, 400, 800]

/** Plain :value is not a Native input write. Keep its real text in sync without
 * echoing keyboard edits (which would reset selection/IME), or writing old nodes. */
export function useNativeInputValue(value: Readonly<Ref<string>>, isComposing?: Readonly<Ref<boolean>>) {
    const nativeInput = ref<NativeInputElement | null>(null)
    let mounted = false
    let disposed = false
    let revision = 0
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    function cancelRetry() {
        if (retryTimer !== undefined) clearTimeout(retryTimer)
        retryTimer = undefined
    }
    let lastElement: NativeInputElement | null = null
    let lastValue: string | null = null

    function recordNativeInput(text: string) {
        cancelRetry()
        revision += 1
        lastElement = nativeInput.value
        lastValue = text
    }

    function syncNativeInput() {
        sync(0)
    }

    function sync(attempt: number) {
        cancelRetry()
        const version = ++revision
        const element = nativeInput.value
        if (!mounted || disposed || !element || isComposing?.value) return
        nextTick(() => {
            if (version !== revision || disposed || nativeInput.value !== element || isComposing?.value) return
            if (lastElement !== element) {
                lastElement = element
                lastValue = null
            }
            // Read after the parent's v-model handler/render, including filters that
            // reject an edit without changing modelValue at all.
            const text = value.value
            if (lastValue === text) return
            // First-frame renders can leave the node unbuilt: forget the optimistic write and try again
            // while this exact text is still wanted (a keyboard edit or new value supersedes it).
            let failed = false
            const retry = () => {
                failed = true
                if (version !== revision || disposed || nativeInput.value !== element) return
                if (lastElement === element && lastValue === text) lastValue = null
                if (attempt >= NATIVE_RETRY_DELAYS.length) return
                cancelRetry()
                retryTimer = setTimeout(() => {
                    retryTimer = undefined
                    if (version === revision && !disposed && nativeInput.value === element && value.value === text) sync(attempt + 1)
                }, NATIVE_RETRY_DELAYS[attempt])
            }
            try {
                if (typeof element.invoke === 'function') {
                    element.invoke({ method: 'setValue', params: { value: text }, fail: retry }).exec()
                } else if ('value' in element) {
                    element.value = text
                } else {
                    return
                }
                // A synchronous fail already scheduled the retry; do not mark the text as written.
                if (!failed) lastValue = text
            } catch {
                // Do not cache a failed write to a disappearing/not-yet-ready node.
                lastValue = null
            }
        })
    }

    watch([nativeInput, value, () => isComposing?.value], syncNativeInput, { flush: 'post' })
    onMounted(() => {
        mounted = true
        syncNativeInput()
    })
    onUnmounted(() => {
        cancelRetry()
        disposed = true
        revision += 1
        lastElement = null
        lastValue = null
    })
    return { nativeInput, syncNativeInput, recordNativeInput, isDisposed: () => disposed }
}
