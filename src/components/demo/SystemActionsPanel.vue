<script setup lang="ts">
import type { BatteryInfo, SystemOperation, SystemSettingsSection } from '@mizar/core';

const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown]; busy: [value: boolean]; focus: []; blur: [] }>();
const actions: { operation: SystemOperation; label: string }[] = [
  { operation: 'openURL', label: '外部链接' }, { operation: 'makePhoneCall', label: '拨号确认' },
  { operation: 'composeEmail', label: '邮件撰写' }, { operation: 'openSystemSettings', label: '系统设置' },
  { operation: 'composeSMS', label: '短信编辑' },
  { operation: 'getBatteryInfo', label: '电量快照' }, { operation: 'setKeepScreenOn', label: '屏幕保持' },
];
const sections: { value: SystemSettingsSection; label: string }[] = [
  { value: 'app', label: '应用' }, { value: 'wifi', label: 'Wi-Fi' }, { value: 'bluetooth', label: '蓝牙' },
  { value: 'location', label: '定位' }, { value: 'notifications', label: '通知' },
  { value: 'wireless', label: '无线网络' }, { value: 'security', label: '安全' },
  { value: 'lock-password', label: '锁屏密码' }, { value: 'data-roaming', label: '漫游' },
  { value: 'date', label: '日期时间' }, { value: 'display', label: '显示' },
  { value: 'sound', label: '声音' }, { value: 'storage', label: '存储' },
  { value: 'battery-optimization', label: '电池优化' }, { value: 'nfc', label: 'NFC' },
  { value: 'device', label: '设备信息' }, { value: 'vpn', label: 'VPN' },
  { value: 'accessibility', label: '无障碍' }, { value: 'development', label: '开发者' },
  { value: 'hotspot', label: '热点' },
];
const operations = ref(mz.getCapabilities().operations);
const pending = ref<SystemOperation | null>(null);
const battery = ref<BatteryInfo | null>(null);
const url = ref('https://example.com');
const phone = ref('');
const recipients = ref('');
const subject = ref('');
const body = ref('');
const smsRecipients = ref('');
const smsBody = ref('');
const section = ref<SystemSettingsSection>('app');
const screenRequested = ref(false);
const status = ref('尚未执行系统动作；请先查看实际能力。');
const visible = ref(true);
const detailsOpen = ref(false);
const disabled = computed(() => !!props.disabled || pending.value !== null || retired || !visible.value);
const batteryText = computed(() => battery.value
  ? `电量：${battery.value.level === null ? '未知' : Math.round(battery.value.level * 100) + '%'} · 充电：${battery.value.isCharging === null ? '未知' : battery.value.isCharging ? '是' : '否'}`
  : '未读取电量；不会自动轮询。');
// Runtime-owned lifetime fence prevents old page cleanup from calling the stable
// facade after configureMizar has replaced its owner, even with the same appId.
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
let retired = false; let revision = 0;
const alive = () => !retired && !lifetime.getStats().disposed;
const supported = (operation: SystemOperation) => operations.value[operation] === true;
function refreshCapabilities() { if (alive()) operations.value = mz.getCapabilities().operations; }
async function releaseScreen() {
  if (!screenRequested.value || lifetime.getStats().disposed) { screenRequested.value = false; return; }
  try { await mz.setKeepScreenOn({ keepScreenOn: false }); screenRequested.value = false; }
  catch { /* Keep the local intent for an explicit retry; runtime disposal is the final cleanup. */ }
}
function hide() {
  visible.value = false; revision++; emit('blur');
  if (pending.value !== null) { pending.value = null; status.value = '页面已隐藏；不会把迟到结果写回，返回后可重新操作。'; emit('busy', false); }
  void releaseScreen();
}
function dispose() { if (retired) return; hide(); retired = true; lifetime.dispose(); }
onHide(hide);
onShow(() => { if (!alive()) return; visible.value = true; refreshCapabilities(); });
onUnload(dispose);
onUnmounted(dispose);
async function run(operation: SystemOperation, work: () => Promise<unknown>) {
  if (!alive() || disabled.value || !supported(operation)) return;
  const current = ++revision; pending.value = operation; status.value = '正在等待当前平台返回…'; emit('busy', true);
  try {
    const result = await work();
    if (!alive() || !visible.value || current !== revision) return;
    if (operation === 'getBatteryInfo') battery.value = result as BatteryInfo;
    status.value = operation === 'getBatteryInfo' ? '已读取当前电量快照。'
      : operation === 'setKeepScreenOn' ? '本示例的屏幕保持请求已更新；系统仍可能撤销。'
      : '已交给系统或浏览器；不表示网页加载、通话接通、邮件发送或设置改变。';
    emit('result', result);
  } catch (error) {
    if (alive() && visible.value && current === revision) { status.value = '操作未完成，实际错误见下方运行结果。'; emit('failure', error); }
  } finally {
    if (alive() && current === revision) { pending.value = null; refreshCapabilities(); emit('busy', false); }
  }
}
function readBattery() { return run('getBatteryInfo', () => mz.getBatteryInfo()); }
function openURL() { return run('openURL', () => mz.openURL({ url: url.value })); }
function makePhoneCall() { return run('makePhoneCall', () => mz.makePhoneCall({ phoneNumber: phone.value })); }
function composeEmail() { return run('composeEmail', () => mz.composeEmail({ to: recipients.value.split(/[,;，；\n]/).map(value => value.trim()).filter(Boolean), subject: subject.value, body: body.value })); }
function composeSMS() { return run('composeSMS', () => mz.composeSMS({ to: smsRecipients.value.split(/[,;，；\n]/).map(value => value.trim()).filter(Boolean), body: smsBody.value })); }
function openSettings() { return run('openSystemSettings', () => mz.openSystemSettings({ section: section.value })); }
function keepScreen(value: boolean) {
  return run('setKeepScreenOn', async () => {
    if (value) screenRequested.value = true; // hide can release a still-pending request.
    try {
      await mz.setKeepScreenOn({ keepScreenOn: value });
      if (!value) screenRequested.value = false;
      if ((!alive() || !visible.value) && value) await releaseScreen();
      return { keepScreenOnRequested: value, note: '当前 runtime 的请求，不是 OS 持续状态测量。' };
    } catch (error) { if (value) await releaseScreen(); throw error; }
  });
}
</script>

<template>
  <MzView class="system-actions-panel">
    <MzText class="system-actions-panel__title">电话、消息与系统设置</MzText>
    <MzText class="system-actions-panel__note">查看电量，或打开外部链接、拨号和消息编辑页。只在点击后执行；不会自动拨通电话、发送消息或更改设置。</MzText>
    <MzButton class="system-actions-panel__refresh" variant="text" :disabled="disabled" @tap="refreshCapabilities">刷新可用功能</MzButton>

    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">当前电量</MzText>
      <MzText class="system-actions-panel__note" role="status">{{ batteryText }}</MzText>
      <MzButton class="system-actions-panel__battery" variant="outline" :disabled="disabled || !supported('getBatteryInfo')" @tap="readBattery">读取电量</MzButton>
    </MzView>
    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">打开外部链接</MzText>
      <MzText class="system-actions-panel__note">支持 HTTP、HTTPS 或 App Scheme，例如 alipays://。请填写完整地址；目标 App 需要已安装，示例不会自动访问。</MzText>
      <MzInput v-model="url" class="system-actions-panel__url" :disabled="disabled" :maxlength="8192" placeholder="输入完整网页或 App Scheme 地址" accessibility-label="要打开的外部链接地址" @focus="emit('focus')" @blur="emit('blur')" />
      <MzButton class="system-actions-panel__open-url" variant="outline" :disabled="disabled || !supported('openURL') || !url" @tap="openURL">打开链接</MzButton>
    </MzView>
    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">拨号确认 · 不直接拨通</MzText>
      <MzInput v-model="phone" class="system-actions-panel__phone" :disabled="disabled" :maxlength="64" placeholder="请输入要打开拨号确认的号码" accessibility-label="电话号码" @focus="emit('focus')" @blur="emit('blur')" />
      <MzButton class="system-actions-panel__call" variant="outline" :disabled="disabled || !supported('makePhoneCall') || !phone" @tap="makePhoneCall">打开拨号确认</MzButton>
    </MzView>
    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">写邮件 · 不自动发送</MzText>
      <MzInput v-model="recipients" class="system-actions-panel__recipients" :disabled="disabled" :maxlength="5099" placeholder="收件人邮箱，多个用逗号分隔" accessibility-label="邮件收件人" @focus="emit('focus')" @blur="emit('blur')" />
      <MzInput v-model="subject" class="system-actions-panel__subject" :disabled="disabled" :maxlength="200" placeholder="邮件主题（选填）" accessibility-label="邮件主题" @focus="emit('focus')" @blur="emit('blur')" />
      <MzTextarea v-model="body" class="system-actions-panel__body" :disabled="disabled" :maxlength="10000" :height="100" placeholder="邮件正文（选填）" accessibility-label="邮件正文" @focus="emit('focus')" @blur="emit('blur')" />
      <MzButton class="system-actions-panel__email" variant="outline" :disabled="disabled || !supported('composeEmail') || !recipients" @tap="composeEmail">打开邮件编辑页</MzButton>
    </MzView>
    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">写短信 · 不自动发送</MzText>
      <MzInput v-model="smsRecipients" class="system-actions-panel__sms-recipients" :disabled="disabled" :maxlength="649" placeholder="收件号码，多个用逗号分隔" accessibility-label="短信收件号码" @focus="emit('focus')" @blur="emit('blur')" />
      <MzTextarea v-model="smsBody" class="system-actions-panel__sms-body" :disabled="disabled" :maxlength="10000" :height="100" placeholder="短信草稿（选填）" accessibility-label="短信草稿" @focus="emit('focus')" @blur="emit('blur')" />
      <MzButton class="system-actions-panel__sms" variant="outline" :disabled="disabled || !supported('composeSMS') || !smsRecipients" @tap="composeSMS">打开短信编辑页</MzButton>
      <MzText class="system-actions-panel__note">只准备草稿，不申请发送短信权限。是否发送仍由你在系统编辑页确认。</MzText>
    </MzView>
    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">选择系统设置</MzText>
      <MzView class="system-actions-panel__settings">
        <MzButton v-for="item in sections" :key="item.value" class="system-actions-panel__settings-choice" size="small" :disabled="disabled" :variant="section === item.value ? 'primary' : 'outline'" :accessibility-label="item.label + (section === item.value ? '，已选择' : '')" @tap="section = item.value">{{ item.label }}</MzButton>
      </MzView>
      <MzText class="system-actions-panel__note">只打开设置页，不更改开关。不支持的分类会提示原因，不代为跳到其他页面。</MzText>
      <MzButton class="system-actions-panel__open-settings" variant="outline" :disabled="disabled || !supported('openSystemSettings')" @tap="openSettings">打开所选设置</MzButton>
    </MzView>
    <MzView class="system-actions-panel__section">
      <MzText class="system-actions-panel__label">让屏幕保持亮起</MzText>
      <MzText class="system-actions-panel__note" role="status">{{ screenRequested ? '已请求屏幕保持亮起，系统仍可能因省电而取消。' : '本示例未请求屏幕保持亮起。' }} 离开时撤销本示例的请求，返回后不会自动开启。</MzText>
      <MzButton class="system-actions-panel__keep-on" variant="outline" :disabled="disabled || !supported('setKeepScreenOn') || screenRequested" @tap="keepScreen(true)">保持屏幕亮起</MzButton>
      <MzButton class="system-actions-panel__keep-off" variant="text" :disabled="disabled || !supported('setKeepScreenOn') || !screenRequested" @tap="keepScreen(false)">取消屏幕保持</MzButton>
    </MzView>
    <MzText class="system-actions-panel__note" role="status" aria-live="polite">{{ status }}</MzText>
    <MzButton class="system-actions-panel__details-toggle" variant="text" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起功能说明' : '查看平台支持与说明' }}</MzButton>
    <MzView v-if="detailsOpen" class="system-actions-panel__details">
      <MzText class="system-actions-panel__note">当前 operations 声明不代表权限已授权或全部参数受支持。桥接握手后可刷新。opened 不表示网页加载、电话接通或消息已发送；模拟器未配置相关服务时可能不可用。</MzText>
      <MzView class="system-actions-panel__capabilities">
        <MzView v-for="item in actions" :key="item.operation" class="system-actions-panel__capability">
          <MzText class="system-actions-panel__label">{{ item.label }} · {{ item.operation }}</MzText>
          <MzText class="system-actions-panel__availability" :class="{ 'system-actions-panel__availability--yes': supported(item.operation) }">{{ supported(item.operation) ? '已声明支持' : '当前未声明支持' }}</MzText>
        </MzView>
      </MzView>
      <MzText class="system-actions-panel__note">H5 会显示主线程确认入口；浏览器接受电话／邮件 URI 不证明已安装处理器。小程序的“应用”指微信宿主 OS 设置。屏幕保持只属于本示例的创建实例，不是持续 OS 状态测量。</MzText>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.system-actions-panel { display: flex; flex-direction: column; margin-top: 44rpx; }
.system-actions-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; font-weight: 600; }
.system-actions-panel__note { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.system-actions-panel__label { color: theme.$color-text; font-size: 26rpx; line-height: 44rpx; }
.system-actions-panel__capabilities { display: flex; flex-direction: column; margin-top: 20rpx; padding: 20rpx 24rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.system-actions-panel__capability { display: flex; flex-direction: column; margin-bottom: 16rpx; }
.system-actions-panel__availability { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.system-actions-panel__availability--yes { color: theme.$color-success; }
.system-actions-panel__section { display: flex; flex-direction: column; margin-top: 36rpx; }
.system-actions-panel__section > .mz-button, .system-actions-panel__section > .mz-input, .system-actions-panel__section > .mz-textarea { margin-top: 20rpx; }
.system-actions-panel__settings { display: flex; flex-direction: row; flex-wrap: wrap; margin-top: 16rpx; }
.system-actions-panel__settings-choice.mz-button { width: 152rpx; flex-shrink: 0; margin-right: 16rpx; margin-bottom: 16rpx; padding: 16rpx; }
</style>
