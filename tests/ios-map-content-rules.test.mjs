import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = readFileSync(new URL('../hosts/ios/Mizar/MizarMapOwner.m', import.meta.url), 'utf8');

test('iOS 选点保留原定位服务的前台窗口，主文档加载失败时释放地图', () => {
  assert.match(source, /map\.modalPresentationStyle\s*=\s*\[mode isEqual:@"choose"\] \? UIModalPresentationOverFullScreen/);
  assert.match(source, /didFailProvisionalNavigation:[\s\S]*?didFailNavigation:navigation withError:error/);
  assert.match(source, /didFailNavigation:\(WKNavigation \*\)navigation[\s\S]*?NSURLErrorCancelled;\s*\[self finish:MapFailure\(cancelled \? @"CANCELLED" : @"SYSTEM_ERROR"\)\]/);
});

test('iOS 地图：选点初始化只读已授权状态，其他模式和外部参数都不能申请定位', t => {
  assert.match(source, /send:@"__mizarLocalMapInit" value:MapDocumentConfig\(self\.config\)/);
  assert.doesNotMatch(source.match(/BOOL valid=MapFields\(args,@\[[^\]]+\]/)[0], /locateOnOpen/);
  if (process.platform !== 'darwin') return t.skip('需要 Apple Foundation');
  const factory = source.match(/^static NSDictionary \*MapDocumentConfig\(NSDictionary \*config\) \{[\s\S]*?^\}/m);
  assert.ok(factory);
  const dir = mkdtempSync(join(tmpdir(), 'mizar-ios-map-location-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const binary = join(dir, 'check');
  // 测试替身仅提供只读属性；不访问本机定位或触发权限弹框。
  const input = `
    #import <Foundation/Foundation.h>
    typedef NS_ENUM(int, CLAuthorizationStatus) {
      kCLAuthorizationStatusNotDetermined, kCLAuthorizationStatusRestricted, kCLAuthorizationStatusDenied,
      kCLAuthorizationStatusAuthorizedAlways, kCLAuthorizationStatusAuthorizedWhenInUse
    };
    static CLAuthorizationStatus statusValue;
    static int reads;
    @interface CLLocationManager : NSObject
    @property (readonly) CLAuthorizationStatus authorizationStatus;
    @end
    @implementation CLLocationManager
    - (CLAuthorizationStatus)authorizationStatus { reads++; return statusValue; }
    @end
    ${factory[0]}
    int main(void) {
      @autoreleasepool {
        NSMutableArray *result = [NSMutableArray new];
        for (NSString *mode in @[@"open", @"context", @"choose"]) {
          for (int i = 0; i < 5; i++) {
            statusValue = (CLAuthorizationStatus)i;
            NSDictionary *config = MapDocumentConfig(@{@"mode": mode});
            [result addObject:config[@"locateOnOpen"] ?: NSNull.null];
          }
        }
        [NSFileHandle.fileHandleWithStandardOutput writeData:[NSJSONSerialization dataWithJSONObject:result options:0 error:NULL]];
        return reads == 5 ? 0 : 1;
      }
    }`;
  const build = spawnSync('xcrun', ['--sdk', 'macosx', 'clang', '-x', 'objective-c', '-fobjc-arc',
    '-Werror', '-framework', 'Foundation', '-o', binary, '-'], { input, encoding: 'utf8', timeout: 60000 });
  assert.equal(build.status, 0, build.stderr);
  const run = spawnSync(binary, [], { encoding: 'utf8', timeout: 10000 });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(JSON.parse(run.stdout), [...Array(10).fill(null), false, false, false, true, true]);
});

test('iOS 地图：实际 WebKit 能编译生产资源规则，并且只放行指定路径', t => {
  if (process.platform !== 'darwin') return t.skip('需要 macOS 系统 WebKit');
  // 直接使用宿主的工厂，避免测试一份能编译、但实际窗口没用的规则。
  const factory = source.match(/^static NSArray<NSDictionary \*> \*MapContentRules\(void\) \{[\s\S]*?^\}/m);
  assert.ok(factory);
  assert.match(source, /NSArray \*rules = MapContentRules\(\);\s*NSData \*JSON=\[NSJSONSerialization dataWithJSONObject:rules/);
  const dir = mkdtempSync(join(tmpdir(), 'mizar-ios-map-rules-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const binary = join(dir, 'check');
  const input = `
    #import <WebKit/WebKit.h>
    ${factory[0]}
    int main(int argc, const char **argv) {
      @autoreleasepool {
        NSURL *url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]] isDirectory:YES];
        WKContentRuleListStore *store = [WKContentRuleListStore storeWithURL:url];
        NSData *data = [NSJSONSerialization dataWithJSONObject:MapContentRules() options:0 error:NULL];
        NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        [store compileContentRuleListForIdentifier:@"map-test" encodedContentRuleList:json
            completionHandler:^(WKContentRuleList *list, NSError *error) {
          if (error || !list) { NSLog(@"%@", error); exit(1); }
          [NSFileHandle.fileHandleWithStandardOutput writeData:data];
          exit(0);
        }];
        [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:10]];
        return 2;
      }
    }`;
  const build = spawnSync('xcrun', ['--sdk', 'macosx', 'clang', '-x', 'objective-c', '-fobjc-arc',
    '-Werror', '-framework', 'Foundation', '-framework', 'WebKit', '-o', binary, '-'],
  { input, encoding: 'utf8', timeout: 60000 });
  assert.equal(build.status, 0, build.stderr);
  const run = spawnSync(binary, [dir], { encoding: 'utf8', timeout: 15000 });
  assert.equal(run.status, 0, run.stderr);
  const [deny, ...exceptions] = JSON.parse(run.stdout);
  assert.deepEqual(deny, { trigger: { 'url-filter': '.*' }, action: { type: 'block' } });
  const filters = exceptions.map(({ trigger, action }) => {
    assert.equal(action.type, 'ignore-previous-rules');
    return new RegExp(trigger['url-filter'], 'i');
  });
  const matches = url => filters.some(filter => filter.test(url));
  const api = 'https://api.tianditu.gov.cn/';
  for (const path of ['api', 'qv', 'apiserver/ajaxproxy', 'v4.0/components.js', 'v4.0/service.js',
    'v4.0/military.js', 'v4.0/css/map.css', 'v4.0/image/icon/marker.png']) {
    assert.ok(matches(api + path), path);
    assert.ok(matches(api + path + '?v=4.0'), path);
    assert.equal(matches(api + path + '.other'), false, path);
  }
  for (const url of ['mizar-map://picker/index.html', 'mizar-map://picker/picker.css', 'data:image/png;base64,AA',
    'https://t0.tianditu.gov.cn/vec_c/wmts?x=1', 'https://t7.tianditu.gov.cn/cva_c/wmts?x=1']) assert.ok(matches(url), url);
  for (const url of ['mizar-map://other/index.html', 'https://api.tianditu.gov.cn.example/api', 'http://api.tianditu.gov.cn/api',
    api + 'v4.0/image/icon.js', api + 'api/subpath', 'https://t8.tianditu.gov.cn/vec_c/wmts?x=1',
    'https://t0.tianditu.gov.cn/vec_c/wmts', 'data:text/html,foo']) assert.equal(matches(url), false, url);
});
