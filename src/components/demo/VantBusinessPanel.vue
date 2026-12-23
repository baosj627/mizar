<script setup lang="ts">
import type { MzAddressEditInfo, MzAddressItem, MzContactEditInfo, MzContactItem, MzCouponInfo, MzAreaSelection } from '@mizar/ui';
import coffeePhoto from '../../assets/products/coffee.jpg';
import watchPhoto from '../../assets/products/watch.jpg';
import backpackPhoto from '../../assets/products/backpack.jpg';
defineProps<{ example: string }>();
const productPhotos = { coffee: coffeePhoto, watch: watchPhoto, bag: backpackPhoto };
const message = ref('点击示例，体验交互反馈');
const addressId = ref<string | number | null>('home'); const contactId = ref<string | number | null>('alice'); const couponId = ref<string | number | null>(null); const code = ref(''); const checked = ref(true);
const areas = mz.canIUse('getRegionData') ? mz.getRegionData({ provinceCode: '33' }).options : [];
const areaCode = ref('330106'); const cityCode = ref('3301');
const addressSeed: Partial<MzAddressEditInfo> = { id: 'home', name: '张三', tel: '13800000000', province: '浙江省', city: '杭州市', county: '西湖区', areaCode: '330106', addressDetail: '示例路演示楼 A 室', isDefault: true };
const addressDraft = ref<Partial<MzAddressEditInfo>>({}); const contactDraft = ref<Partial<MzContactEditInfo>>({});
const addresses = ref<MzAddressItem[]>([{ id: 'home', name: '张三', tel: '13800000000', address: '浙江省杭州市西湖区示例路演示楼 A 室', isDefault: true }, { id: 'office', name: '李四', tel: '13900000000', address: '浙江省杭州市拱墅区示例路演示楼 B 室' }]);
const unavailableAddresses: MzAddressItem[] = [{ id: 'unavailable', name: '王五', tel: '13700000000', address: '演示不可配送地址' }];
const contacts = ref<MzContactItem[]>([{ id: 'alice', name: '张三', tel: '13800000000', isDefault: true }, { id: 'bob', name: '李四', tel: '13900000000' }]);
const coupons = ref<MzCouponInfo[]>([{ id: 'cash', name: '新人满减券', value: 1500, condition: '满 100 元可用', description: '适用普通商品，不与同类券叠加', startAt: 1767225600, endAt: 1798675200 }, { id: 'discount', name: '会员折扣券', value: 0, valueDesc: '8.8', unitDesc: '折', condition: '无门槛', description: '折扣展示由业务传入，实际金额由业务计算' }]);
const unavailableCoupons: MzCouponInfo[] = [{ id: 'expired', name: '已过期优惠券', value: 2000, condition: '满 200 元可用', reason: '已超过使用期限', endAt: 1704067200 }, { id: 'limited', name: '指定商品优惠券', value: 500, condition: '满 50 元可用', reason: '当前商品不在适用范围' }];
function savedAddress(value: MzAddressEditInfo) { addressDraft.value = { ...value }; message.value = '已校验本地地址：' + value.name + ' · ' + value.province + value.city + value.county + value.addressDetail; }
function savedContact(value: MzContactEditInfo) { contactDraft.value = { ...value }; message.value = '已校验本地联系人：' + value.name; }
function exchanged(value: string) { if (value !== 'MIZAR') { message.value = '本地演示码为 MIZAR，没有发起兑换请求'; return; } if (coupons.value.some(item => item.id === 'demo')) { message.value = '此演示码已添加过'; return; } coupons.value = [...coupons.value, { id: 'demo', name: '本地演示优惠券', value: 1000, condition: '满 60 元可用', description: '仅当前演示会话存在' }]; code.value = ''; message.value = '已在当前演示列表添加优惠券'; }
function areaConfirmed(value: MzAreaSelection) { message.value = '已选择：' + value.selectedOptions.map(item => item.label).join(' / '); }
function addAddress() { const id = 'demo-' + addresses.value.length; addresses.value = [...addresses.value, { id, name: '演示联系人', tel: '13600000000', address: '仅在当前页面添加的演示地址' }]; message.value = '已添加本地演示地址，未保存到服务器'; }
function addContact() { contacts.value = [...contacts.value, { id: 'demo-' + contacts.value.length, name: '演示联系人', tel: '13600000000' }]; message.value = '已添加本地演示联系人'; }
</script>
<template>
  <MzView class="vant-business">
    <MzView v-if="example === 'product-card'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">基础用法</MzText><MzProductCard class="vant-business__product" title="手冲咖啡礼盒" desc="浅烘焙 · 250g · 新鲜烘焙" :thumb="productPhotos.coffee" :price="29.9" :num="2" @tap="message = '点击商品卡片'" @thumb-tap="message = '点击商品图片'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">营销信息</MzText><MzProductCard class="vant-business__product" title="极简石英腕表" desc="银色表盘 · 舒适腕带" :thumb="productPhotos.watch" tag="新品" price="29.90" origin-price="49.90" :num="1" @tap="message = '点击营销商品'"><template #tags><MzTag tone="primary">包邮</MzTag><MzTag tone="neutral">30 天售后</MzTag></template></MzProductCard></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">自定义页脚</MzText><MzProductCard class="vant-business__product" title="轻旅行双肩包" desc="耐磨织物 · 多格收纳 · 日常出行" :thumb="productPhotos.bag" price="18.00" :num="1"><template #footer><MzButton size="small" variant="outline" @tap="message = '已加入本地购物车演示'">加入购物车</MzButton></template></MzProductCard></MzView>
    </MzView>
    <MzView v-else-if="example === 'address-list'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">选择、默认标签与不可配送地址</MzText><MzAddressList v-model="addressId" :list="addresses" :disabled-list="unavailableAddresses" @select="message = '已选择：' + $event.name" @edit="message = '编辑意图：' + $event.name" @select-disabled="message = '该演示地址不支持配送'" @edit-disabled="message = '编辑不可配送地址：' + $event.name" @add="addAddress" /><MzText class="vant-business__hint">点击地址切换选中；编辑按钮不改变选择。</MzText></MzView>
    </MzView>
    <MzView v-else-if="example === 'address-edit'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">表单校验、地区选择和默认地址</MzText><MzView class="vant-business__actions"><MzButton size="small" variant="outline" @tap="addressDraft = { ...addressSeed }; message = '已填入演示地址'">填入示例</MzButton><MzButton size="small" variant="text" @tap="addressDraft = {}; message = '已清空表单'">清空</MzButton></MzView><MzAddressEdit :address-info="addressDraft" :regions="areas" show-delete show-set-default @save="savedAddress" @delete="message = '收到本地删除意图，不删除真实数据'" @invalid="message = '请先补全红色提示字段'" /><MzText class="vant-business__hint">试试直接保存空表单，再填入示例查看校验效果。</MzText></MzView>
    </MzView>
    <MzView v-else-if="example === 'contact-card'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">添加联系人</MzText><MzContactCard @tap="message = '添加联系人意图'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">编辑联系人</MzText><MzContactCard type="edit" name="张三" tel="13800000000" @tap="message = '编辑联系人意图'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">不可编辑</MzText><MzContactCard type="edit" name="李四" tel="13900000000" :editable="false" /></MzView>
    </MzView>
    <MzView v-else-if="example === 'contact-list'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">选择、编辑和新增</MzText><MzContactList v-model="contactId" :list="contacts" :disabled-list="[{ id: 'off', name: '暂不可选联系人', tel: '13700000000' }]" @select="message = '已选择：' + $event.name" @edit="message = '编辑意图：' + $event.name" @add="addContact" /><MzText class="vant-business__hint">包含默认联系人和禁用项；新增仅更新本页列表。</MzText></MzView>
    </MzView>
    <MzView v-else-if="example === 'contact-edit'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">必填校验与默认联系人</MzText><MzView class="vant-business__actions"><MzButton size="small" variant="outline" @tap="contactDraft = { id: 'demo', name: '张三', tel: '13800000000' }; message = '已填入演示联系人'">填入示例</MzButton><MzButton size="small" variant="text" @tap="contactDraft = {}; message = '已清空表单'">清空</MzButton></MzView><MzContactEdit :contact-info="contactDraft" is-edit show-set-default @save="savedContact" @delete="message = '收到本地删除意图，不删除真实联系人'" @invalid="message = '姓名与手机号码需要通过校验'" /></MzView>
    </MzView>
    <MzView v-else-if="example === 'coupon'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">金额券与选中状态</MzText><MzCoupon :coupon="coupons[0]" :chosen="couponId === 'cash'" @select="couponId = $event.id; message = '已选择金额券'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">折扣文案</MzText><MzCoupon :coupon="coupons[1]" :chosen="couponId === 'discount'" @select="couponId = $event.id; message = '已选择折扣券'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">不可用原因</MzText><MzCoupon :coupon="unavailableCoupons[0]" disabled /></MzView>
    </MzView>
    <MzView v-else-if="example === 'coupon-list'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">优惠券选择与本地兑换</MzText><MzCouponList v-model="couponId" v-model:code="code" :coupons="coupons" :disabled-coupons="unavailableCoupons" @change="message = $event === null ? '已取消使用优惠券' : '已选择优惠券：' + $event" @exchange="exchanged" /><MzText class="vant-business__hint">试用兑换码 MIZAR，在当前列表添加一张演示券。</MzText></MzView>
    </MzView>
    <MzView v-else-if="example === 'submit-bar'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">基础用法 · 金额单位分</MzText><MzSubmitBar :price="3050" :safe-area-inset-bottom="false" button-text="提交订单" @submit="message = '触发 submit 事件，没有创建订单'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">禁用状态</MzText><MzSubmitBar disabled :price="3050" :safe-area-inset-bottom="false" tip="当前演示地址不支持配送" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">加载状态</MzText><MzSubmitBar loading :price="3050" :safe-area-inset-bottom="false" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">插槽组合</MzText><MzSubmitBar :price="checked ? 3050 : 0" :disabled="!checked" :safe-area-inset-bottom="false" @submit="message = '已选择的商品已触发本地 submit 事件'"><MzCheckbox v-model="checked" label="全选" /></MzSubmitBar></MzView>
    </MzView>
    <MzView v-else-if="example === 'area'" class="vant-business__examples">
      <MzView class="vant-business__card"><MzText class="vant-business__heading">省市区三级联动</MzText><MzArea v-model="areaCode" :regions="areas" @confirm="areaConfirmed" @cancel="message = '已取消，保留原地区'" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">只选择省 / 市</MzText><MzArea v-model="cityCode" :regions="areas" :columns-num="2" title="选择省 / 市" placeholder="请选择省 / 市" @confirm="areaConfirmed" /></MzView>
      <MzView class="vant-business__card"><MzText class="vant-business__heading">禁用与加载状态</MzText><MzView class="vant-business__variant"><MzArea :model-value="areaCode" :regions="areas" disabled /></MzView><MzArea :regions="[]" loading /><MzText class="vant-business__hint">可使用内置离线地区，也可通过 regions 传入自己的地区树。</MzText></MzView>
    </MzView>
    <MzView class="vant-business__result" role="status" aria-live="polite"><MzText class="vant-business__result-label">操作反馈</MzText><MzText class="vant-business__hint">{{ message }}</MzText></MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.vant-business, .vant-business__examples { display: flex; flex-direction: column; width: 100%; }
.vant-business__card { @include demo.card; margin-bottom: demo.$section-gap; }
.vant-business__heading { @include demo.title; margin-bottom: 20rpx; }
.vant-business__hint { @include demo.hint; margin-top: 16rpx; }
.vant-business__actions { display: flex; flex-direction: row; align-items: center; margin-bottom: 24rpx; }
.vant-business__actions > .mz-button { margin-right: 16rpx; }
.vant-business__result { @include demo.card; padding: 24rpx 32rpx; }
.vant-business__result-label { color: theme.$color-primary; font-size: 24rpx; line-height: 36rpx; font-weight: 600; }
.vant-business__variant { margin-bottom: 24rpx; }
.vant-business__card .vant-business__product { border: 0; padding: 0; background-color: transparent; }
</style>
