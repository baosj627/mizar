# @mizar/pinia

官方 Pinia 的 Mizar 跨端入口。

```ts
import { defineStore, storeToRefs, applicationPinia } from '@mizar/pinia';
```

应用入口自动安装；组件外显式传入 `applicationPinia`。默认不持久化 Store，不替代请求缓存或 MMKV。
