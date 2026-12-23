<script setup lang="ts">
import { inject } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { navbarDockOwnership } from './trailing-dock-actions.ts';
import MzNavbarBackIcon from './MzNavbarBackIcon.vue';
import { useNavbarBackDrag } from './navbar-back-drag.ts';
defineOptions({ inheritAttrs: false });
// 不再透传第二份 @tap/@click：页内和 Dock 都只走 Navbar 的 @back。
defineEmits<{ tap: []; click: [] }>();
const owner = inject(navbarDockOwnership, undefined);
const local = owner?.localBack, label = owner?.label, disabled = owner?.disabled;
function activate() { if (local?.value && !disabled?.value) owner?.back(); }
const backDrag = useNavbarBackDrag(() => !!local?.value && !disabled?.value, activate);
</script>
<template>
  <MzView v-if="local" v-bind="{ ...$attrs, ...backDrag.touch }" :class="{ 'mz-navbar__pressable': !disabled }" role="button" :aria-label="label" :accessibility-element="true"
    accessibility-traits="button" :accessibility-label="label" :aria-disabled="disabled ? 'true' : undefined" @tap="backDrag.tap">
    <slot><MzNavbarBackIcon /></slot>
  </MzView>
</template>
