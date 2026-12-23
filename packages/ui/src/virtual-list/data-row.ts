import { defineComponent, type PropType, type Ref } from '@mizar/vue';

/** 数据行身份与业务 slot 分开：分页/父组件更新不重新渲染全部原生行壳。 */
export interface VirtualDataRow { item: any; index: number; key: string | number; height: number | undefined; measuring: false }
export type VirtualDataRenderer = Ref<((row: VirtualDataRow) => any) | undefined>;

/** 只有被原生窗口挂载的内容才订阅 slot 改变，仍保留外部闭包/响应状态的更新。 */
export const VirtualDataContent = defineComponent({
  name: 'MzVirtualDataContent',
  props: {
    row: { type: Object as PropType<VirtualDataRow>, required: true },
    renderer: { type: Object as PropType<VirtualDataRenderer>, required: true },
  },
  setup(props) { return () => props.renderer.value?.(props.row); },
});
